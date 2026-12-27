import { expect, test } from "bun:test";
import type { FileDetails, LookUp } from "@fretsight/schema";
import { withLookUp } from "../src/lib/api/mutations.ts";

const found = {
  title: "Lantern Road",
  artist: "The Porch Swings",
  album: "Late Summer",
  year: 2004,
  cover: btoa("\u00ff\u00d8\u00ff"),
};
const tags = (values: Partial<FileDetails>): FileDetails => ({
  title: null,
  artist: null,
  album: null,
  year: null,
  isrc: null,
  ...values,
});
const file = (details: FileDetails | null) => ({ details, durationMs: 200_000, picture: null });
const saved = { title: "Track 07", artist: "June", cover: null };

function answering(answer: typeof found | null = found) {
  const asked: LookUp[] = [];
  return {
    asked,
    ask: (name: LookUp) => {
      asked.push(name);
      return Promise.resolve({ found: answer });
    },
  };
}

test("a new file is looked up by its own name when the song takes that", async () => {
  const { asked, ask } = answering();
  const read = file(
    tags({ title: "lantern road", artist: "the porch swings", isrc: "QZABC2400001" }),
  );
  const full = await withLookUp(read, saved, true, ask);
  expect(asked).toEqual([
    { title: "lantern road", artist: "the porch swings", durationMs: 200_000 },
  ]);
  const { cover: _, ...names } = found;
  expect(full.details).toEqual({ ...names, isrc: "QZABC2400001" });
  expect([...new Uint8Array(await full.picture!.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff]);
});

test("and by the name of the song when it keeps that", async () => {
  const { asked, ask } = answering();
  const read = file(tags({ title: "lantern road", album: "My tape" }));
  const full = await withLookUp(read, saved, false, ask);
  expect(asked).toMatchObject([{ title: "Track 07", artist: "June" }]);
  expect(full.details).toMatchObject({ title: "lantern road", album: "My tape", year: null });
});

test("a cover that is there stays, and without a find or an artist nothing changes", async () => {
  const { ask } = answering();
  const covered = { ...saved, cover: "/api/songs/s1/cover?v=1" };
  expect((await withLookUp(file(null), covered, true, ask)).picture).toBeNull();
  const nothing = file(null);
  expect(await withLookUp(nothing, saved, true, answering(null).ask)).toBe(nothing);
  const { asked, ask: never } = answering();
  expect(await withLookUp(nothing, { ...saved, artist: null }, true, never)).toBe(nothing);
  expect(asked).toEqual([]);
});
