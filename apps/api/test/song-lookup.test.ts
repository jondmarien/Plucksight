import { describe, expect, test } from "bun:test";
import { SongDetailSchema } from "@fretsight/schema";
import { createLogger } from "../src/log.ts";
import { SongLookup } from "../src/song-lookup.ts";
import type { FetchLike } from "../src/youtube.ts";
import { createHarness, readySong } from "./harness.ts";

const ALBUM = "11111111-1111-4111-8111-111111111111";
const COLLECTION = "22222222-2222-4222-8222-222222222222";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7]);

const release = (id: string, title: string, date: string, also: string[] = []) => ({
  status: "Official",
  date,
  "release-group": { id, title, "primary-type": "Album", "secondary-types": also },
});
const recording = (values: object = {}) => ({
  title: "Lantern Road",
  length: 200_000,
  "artist-credit": [{ name: "The Porch Swings" }],
  releases: [
    release(COLLECTION, "Best of Porches", "1999", ["Compilation"]),
    release(ALBUM, "Late Summer", "2004-05-01"),
  ],
  ...values,
});

/** Answers like the two services, and keeps what they were asked. */
function world({
  recordings = [recording()],
  busy = 0,
  covers = { [ALBUM]: jpeg },
  hop = "https://ia800.us.archive.org/picture.jpg",
}: {
  recordings?: object[];
  busy?: number;
  covers?: Record<string, Uint8Array>;
  hop?: string;
} = {}) {
  const asked: string[] = [];
  let left = busy;
  let album = "";
  const fetcher: FetchLike = (input, init) => {
    asked.push(input);
    expect(init.redirect).toBe("manual");
    const url = new URL(input);
    if (url.hostname === "musicbrainz.org")
      return Promise.resolve(
        left-- > 0 ? new Response("busy", { status: 503 }) : Response.json({ recordings }),
      );
    if (url.hostname === "coverartarchive.org") {
      album = url.pathname.split("/")[2] ?? "";
      return Promise.resolve(
        covers[album]
          ? new Response(null, { status: 307, headers: { location: hop } })
          : new Response("none", { status: 404 }),
      );
    }
    return Promise.resolve(new Response(covers[album]));
  };
  return { fetcher, asked };
}
const quiet = createLogger(() => undefined);
const find = (
  { fetcher }: { fetcher: FetchLike },
  song: { title: string; artist: string | null; durationMs?: number | null },
) => new SongLookup(fetcher, quiet, () => Promise.resolve()).find({ durationMs: 200_000, ...song });
const swings = { title: "lantern road", artist: "the porch swings" };

describe("looking up a song", () => {
  test("brings the right spelling, the album it was made for, and its cover", async () => {
    const there = world();
    expect(await find(there, swings)).toEqual({
      title: "Lantern Road",
      artist: "The Porch Swings",
      album: "Late Summer",
      year: 2004,
      cover: Buffer.from(jpeg),
    });
    const query = new URL(there.asked[0]!).searchParams.get("query");
    expect(query).toBe('recording:"lantern road" AND artist:"the porch swings"');
    expect(there.asked).toHaveLength(3);
  });

  test("a name with a dash is tried both ways round, and one without says too little", async () => {
    const title = "Lantern Road - The Porch Swings";
    expect(await find(world(), { title, artist: null })).toMatchObject({
      title: "Lantern Road",
      artist: "The Porch Swings",
    });
    const there = world();
    expect(await find(there, { title: "Lantern Road", artist: null })).toBeNull();
    expect(there.asked).toEqual([]);
  });

  test("another song, another artist or a live version is not it", async () => {
    for (const other of [
      { title: "Lantern Street" },
      { title: "Lantern Road (live)" },
      { "artist-credit": [{ name: "Someone Else" }] },
    ])
      expect(await find(world({ recordings: [recording(other)] }), swings)).toBeNull();
  });

  test("whoever plays along does not change the artist that is there", async () => {
    const credit = [{ name: "The Porch Swings", joinphrase: " feat. " }, { name: "June" }];
    const there = world({ recordings: [recording({ "artist-credit": credit })] });
    expect(await find(there, { ...swings, artist: "The Porch Swings" })).toMatchObject({
      artist: "The Porch Swings",
    });
  });

  test("an album without a picture gives way to the next one", async () => {
    const there = world({ covers: { [COLLECTION]: jpeg } });
    expect(await find(there, swings)).toMatchObject({ album: "Best of Porches", year: 1999 });
    expect(await find(world({ covers: {} }), swings)).toMatchObject({
      album: "Late Summer",
      cover: null,
    });
  });

  test("another take of the song does not bring its album", async () => {
    const original = recording({ length: 150_000 });
    const again = recording({ releases: [release(COLLECTION, "Second Summer", "2015")] });
    const covers = { [ALBUM]: jpeg, [COLLECTION]: jpeg };
    const there = world({ recordings: [original, again], covers });
    expect(await find(there, swings)).toMatchObject({ album: "Second Summer", year: 2015 });
    // The same take, which the database has once more for the album it was made for.
    const same = recording({ length: 201_000 });
    const also = world({ recordings: [again, same], covers });
    expect(await find(also, swings)).toMatchObject({ album: "Late Summer", year: 2004 });
  });

  test("without a length, the take on the album it was made for wins", async () => {
    const live = recording({
      length: 260_000,
      releases: [release(COLLECTION, "Porches Live", "2020", ["Live"])],
    });
    const recordings = [recording({ releases: null }), live, recording()];
    const covers = { [COLLECTION]: jpeg, [ALBUM]: jpeg };
    const unknown = { ...swings, durationMs: null };
    expect(await find(world({ recordings, covers }), unknown)).toMatchObject({
      album: "Late Summer",
      year: 2004,
    });
    expect(await find(world({ recordings: [live], covers }), unknown)).toBeNull();
    expect(await find(world({ recordings: [live], covers }), swings)).toBeNull();
    // With one, the take that is as long does.
    expect(
      await find(world({ recordings, covers }), { ...swings, durationMs: 259_000 }),
    ).toMatchObject({
      album: "Porches Live",
    });
  });

  test("a busy answer is tried again, and is an error when it stays", async () => {
    expect(await find(world({ busy: 3 }), swings)).toMatchObject({ title: "Lantern Road" });
    const there = world();
    let dropped = false;
    const shaky: FetchLike = (url, init) => {
      if (dropped) return there.fetcher(url, init);
      dropped = true;
      return Promise.reject(new TypeError("The connection was closed"));
    };
    expect(await find({ fetcher: shaky }, swings)).toMatchObject({ title: "Lantern Road" });
    const failure = await find(world({ busy: 99 }), swings).catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 502, code: "lookup_unavailable" });
  });

  test("it waits out three busy answers in four, and one that never comes", async () => {
    expect(await find(world({ busy: 20 }), swings)).toMatchObject({ title: "Lantern Road" });
    const there = world();
    const limits: (AbortSignal | null | undefined)[] = [];
    await find(
      { fetcher: (url, init) => (limits.push(init.signal), there.fetcher(url, init)) },
      swings,
    );
    // Each request has its own limit, so that a silent one does not use up the time of the next.
    expect(new Set(limits).size).toBe(limits.length);
  });

  test("only MusicBrainz is told which app is asking", async () => {
    const there = world();
    const told = new Map<string, string | null>();
    const fetcher: FetchLike = (url, init) => {
      told.set(new URL(url).hostname, new Headers(init.headers).get("user-agent"));
      return there.fetcher(url, init);
    };
    await find({ fetcher }, swings);
    expect([...told.keys()]).toHaveLength(3);
    for (const [host, name] of told)
      if (host === "musicbrainz.org")
        expect(name).toMatch(/^Plucksight\/\d+\.\d+\.\d+ \( https:\/\/github\.com\/\S+ \)$/);
      else expect(name).toBe("self-hosted-guitar-tab-app/1.0");
  });

  test("a cover never comes from another house, and has to be a small JPEG", async () => {
    for (const hop of [
      "https://example.com/a.jpg",
      "http://127.0.0.1/a.jpg",
      "https://xarchive.org/",
    ]) {
      const there = world({ hop });
      expect(await find(there, swings)).toMatchObject({ title: "Lantern Road", cover: null });
      expect(there.asked.filter((url) => url === hop)).toEqual([]);
    }
    for (const bytes of [new TextEncoder().encode("<svg>"), new Uint8Array(300 * 1024).fill(0xff)])
      expect(await find(world({ covers: { [ALBUM]: bytes } }), swings)).toMatchObject({
        cover: null,
      });
  });
});

describe("a song that is looked up", () => {
  const lookupPause = () => Promise.resolve();

  test("gets the names, the album and the cover, and keeps its tab", async () => {
    await using harness = await createHarness({
      config: { publicServer: false },
      deps: { fetcher: world().fetcher, lookupPause },
    });
    const { owner, id } = await readySong(harness);
    const { revision } = await owner.song(id);
    const edits = [{ type: "setMeta", title: "lantern road", artist: "the porch swings" }];
    await owner.json("PATCH", `/api/songs/${id}`, { revision, edits });
    const answer = await owner.send("POST", `/api/songs/${id}/look-up`);
    const song = SongDetailSchema.parse(await answer.json());
    expect(song).toMatchObject({
      title: "Lantern Road",
      artist: "The Porch Swings",
      revision: revision + 2,
      status: "ready",
      fileDetails: { album: "Late Summer", year: 2004 },
      analysis: { title: "Lantern Road", artist: "The Porch Swings" },
    });
    const cover = await owner.send("GET", song.cover!);
    expect(new Uint8Array(await cover.arrayBuffer())).toEqual(jpeg);

    const other = await harness.client("b@example.com");
    expect((await other.send("POST", `/api/songs/${id}/look-up`)).status).toBe(404);
  });

  test("keeps the cover and the album that came with its file", async () => {
    await using harness = await createHarness({
      config: { publicServer: false },
      deps: { fetcher: world().fetcher, lookupPause },
    });
    const owner = await harness.client("a@example.com");
    const details = { title: "Lantern Road", album: "My tape", year: null, isrc: null };
    const query = new URLSearchParams({
      title: "Lantern Road",
      promise: "1",
      details: JSON.stringify({ ...details, artist: "The Porch Swings" }),
    });
    const sent = await owner.send("POST", `/api/songs/upload?${query}`, { body: "audio" });
    const { id } = SongDetailSchema.parse(await sent.json());
    const own = new Uint8Array([...jpeg, 1, 2]);
    await owner.send("PUT", `/api/songs/${id}/cover`, { body: own });
    // Not while somebody is working on it.
    expect((await owner.send("POST", `/api/songs/${id}/look-up`)).status).toBe(409);
    await harness.worker.finishAnalysis();
    expect((await owner.send("POST", `/api/songs/${id}/look-up`)).status).toBe(200);
    expect(await owner.song(id)).toMatchObject({ fileDetails: { album: "My tape", year: null } });
    const cover = await owner.send("GET", `/api/songs/${id}/cover`);
    expect(new Uint8Array(await cover.arrayBuffer())).toEqual(own);
  });

  test("does not undo a change that was made while it was looked up", async () => {
    const there = world();
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    let asked: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => (asked = resolve));
    const fetcher: FetchLike = async (url, init) => {
      asked();
      await held;
      return there.fetcher(url, init);
    };
    await using harness = await createHarness({
      config: { publicServer: false },
      deps: { fetcher, lookupPause },
    });
    const { owner, id } = await readySong(harness);
    const rename = async (title: string) => {
      const { revision } = await owner.song(id);
      const edits = [{ type: "setMeta", title, artist: "the porch swings" }];
      await owner.json("PATCH", `/api/songs/${id}`, { revision, edits });
    };
    await rename("lantern road");
    const lookup = owner.send("POST", `/api/songs/${id}/look-up`);
    await waiting;
    await rename("Our arrangement");
    answer();
    expect((await lookup).status).toBe(409);
    expect(await owner.song(id)).toMatchObject({ title: "Our arrangement", cover: null });
  });

  test("a name alone is looked up without saving anything", async () => {
    await using harness = await createHarness({
      config: { publicServer: false },
      deps: { fetcher: world().fetcher, lookupPause },
    });
    const owner = await harness.client("a@example.com");
    const body = { ...swings, durationMs: 200_000 };
    const answer = await owner.json("POST", "/api/songs/look-up", body);
    expect(await answer.json()).toEqual({
      found: {
        title: "Lantern Road",
        artist: "The Porch Swings",
        album: "Late Summer",
        year: 2004,
        cover: Buffer.from(jpeg).toString("base64"),
      },
    });
    const none = await owner.json("POST", "/api/songs/look-up", { ...body, title: "Other" });
    expect(await none.json()).toEqual({ found: null });
  });

  test("is not on a server for strangers", async () => {
    const there = world();
    await using harness = await createHarness({
      config: { publicServer: true },
      deps: { fetcher: there.fetcher, lookupPause },
    });
    const { owner, id } = await readySong(harness);
    expect((await owner.send("POST", `/api/songs/${id}/look-up`)).status).toBe(404);
    const name = { ...swings, durationMs: null };
    expect((await owner.json("POST", "/api/songs/look-up", name)).status).toBe(404);
    expect(there.asked).toEqual([]);
  });
});
