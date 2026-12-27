import {
  plainArtist,
  plainName,
  possibleCredits,
  sameLetters,
  type SongName,
} from "@fretsight/schema";
import { z } from "zod";
import apiPackage from "../package.json" with { type: "json" };
import { HttpError } from "./errors.ts";
import { describeError, type Logger } from "./log.ts";
import { cleanText, type FetchLike, readBytes } from "./youtube.ts";

const SEARCH = "https://musicbrainz.org/ws/2/recording";
const COVERS = "https://coverartarchive.org/release-group";
/** MusicBrainz wants to know which app asks, and where to find the people behind it. */
const TO_MUSICBRAINZ = `Plucksight/${apiPackage.version} ( https://github.com/jondmarien/Plucksight )`;
const TO_OTHERS = "self-hosted-guitar-tab-app/1.0";
/** For everything together. Bun closes a connection that is silent for a minute, and others do too. */
const TIMEOUT_MS = 50_000;
/** MusicBrainz allows one request a second. On 2026-12-27 it turned away three out of four as too many. */
const PAUSE_MS = 1100;
const TRIES = 25;
/** One request without an answer must not use up the time for the next ones. */
const TRY_MS = 8000;
const MAX_ANSWER = 2 * 1024 * 1024;
const MAX_COVER = 256 * 1024;
const MAX_HOPS = 4;
/** Albums that are asked for a cover, because not every one has a picture. */
const MAX_ALBUMS = 3;
const SAME_TAKE_MS = 5000;

const ReleaseSchema = z.object({
  status: z.string().nullish(),
  date: z.string().nullish(),
  "release-group": z.object({
    id: z.uuid(),
    title: z.string(),
    "primary-type": z.string().nullish(),
    "secondary-types": z.array(z.string()).nullish(),
  }),
});
const AnswerSchema = z.object({
  recordings: z.array(
    z.object({
      title: z.string(),
      length: z.number().nullish(),
      "artist-credit": z.array(z.object({ name: z.string(), joinphrase: z.string().nullish() })),
      releases: z.array(ReleaseSchema).nullish(),
    }),
  ),
});
type Recording = z.infer<typeof AnswerSchema>["recordings"][number];
type Release = z.infer<typeof ReleaseSchema>;

export interface FoundSong {
  title: string;
  artist: string;
  album: string | null;
  year: number | null;
  /** A small JPEG. */
  cover: Buffer | null;
}

const creditOf = (recording: Recording): string =>
  recording["artist-credit"].map(({ name, joinphrase }) => name + (joinphrase ?? "")).join("");

const yearOf = ({ date }: Release): number | null => {
  const year = Number(/^\d{4}/.exec(date ?? "")?.[0]);
  return year >= 1000 ? year : null;
};

/** The album a song was made for comes first, then a single, and collections last. */
function rank(release: Release): number {
  const { "primary-type": kind, "secondary-types": also } = release["release-group"];
  const plain = also?.length ? 2 : 0;
  return plain + (kind === "Album" ? 0 : 1) + (release.status === "Official" ? 0 : 4);
}

const byAlbum = (a: Release, b: Release): number =>
  rank(a) - rank(b) || (yearOf(a) ?? 9999) - (yearOf(b) ?? 9999);

/** Without any album a recording comes last. */
function byBestAlbum(a: Recording, b: Recording): number {
  const [best, other] = [a, b].map(({ releases }) => releases?.toSorted(byAlbum)[0]);
  return best && other ? byAlbum(best, other) : Number(!best) - Number(!other);
}

const isLive = (release: Release): boolean =>
  release["release-group"]["secondary-types"]?.includes("Live") ?? false;

/** Only the same song by the same artist, and from a concert only when it is as long. A wrong name or cover is worse than none. */
export function pickRecordings(
  recordings: readonly Recording[],
  credit: { title: string; artist: string },
  durationMs: number | null,
): Recording[] {
  const off = ({ length }: Recording): number =>
    durationMs && length ? Math.abs(length - durationMs) : Number.MAX_SAFE_INTEGER;
  return recordings
    .filter(
      (found) =>
        plainName(found.title) === plainName(credit.title) &&
        plainArtist(creditOf(found)) === plainArtist(credit.artist) &&
        (off(found) <= SAME_TAKE_MS || !found.releases?.length || !found.releases.every(isLive)),
    )
    .toSorted(
      (a, b) =>
        Number(sameLetters(creditOf(b), credit.artist)) -
          Number(sameLetters(creditOf(a), credit.artist)) ||
        off(a) - off(b) ||
        // As good as each other, for one because nobody knows how long ours is.
        byBestAlbum(a, b),
    );
}

/**
 * The albums of the first recording, each once, the likeliest first. Others count as the same take when
 * they are as long: the database often has one for each album.
 */
export function pickReleases(recordings: readonly Recording[]): Release[] {
  const length = recordings[0]?.length;
  const releases = recordings
    .filter(
      (found, i) =>
        i === 0 || !length || (found.length && Math.abs(found.length - length) <= SAME_TAKE_MS),
    )
    .flatMap((found) => found.releases ?? [])
    .toSorted(byAlbum);
  return [
    ...new Map(releases.toReversed().map((r) => [r["release-group"].id, r])).values(),
  ].toReversed();
}

const phrase = (text: string): string => `"${text.replace(/["\\]/g, " ").trim()}"`;

/**
 * Looks up the name, album and cover of a song at MusicBrainz and the Cover Art Archive. They get the
 * title and the artist, and nothing else. Only asked when somebody has ticked the box that says so.
 */
export class SongLookup {
  /** All users share the one request a second. */
  #last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly fetcher: FetchLike,
    private readonly log: Logger,
    private readonly pause: (ms: number) => Promise<void> = Bun.sleep,
  ) {}

  /** Null when there is no such song. An error when nobody can say, so that it can be tried again. */
  async find(song: SongName & { durationMs: number | null }): Promise<FoundSong | null> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    try {
      for (const credit of possibleCredits(song)) {
        const recordings = pickRecordings(
          await this.#search(credit, signal),
          credit,
          song.durationMs,
        );
        const [best] = recordings;
        if (!best) continue;
        const releases = pickReleases(recordings);
        const { release, cover } = await this.#cover(releases, signal);
        const isAlbum = release?.["release-group"]["primary-type"] === "Album";
        const artist = creditOf(best);
        this.log.info("song looked up", { albums: releases.length, cover: cover !== null });
        return {
          title: cleanText(best.title),
          // With `A feat. B` or `A & B` on one side only, what the user has is as good.
          artist: cleanText(
            !song.artist || sameLetters(artist, song.artist) ? artist : song.artist,
          ),
          album: isAlbum ? cleanText(release["release-group"].title) || null : null,
          year: isAlbum ? yearOf(release) : null,
          cover,
        };
      }
      this.log.info("song not found", {});
      return null;
    } catch (error) {
      this.log.warn("song lookup failed", { reason: describeError(error) });
      throw new HttpError(
        502,
        "lookup_unavailable",
        "MusicBrainz did not answer. It is often busy.",
      );
    }
  }

  async #search(
    { title, artist }: { title: string; artist: string },
    signal: AbortSignal,
  ): Promise<Recording[]> {
    const first = artist.split(/\s(?:feat|ft|featuring)\b/i)[0] ?? artist;
    const query = `recording:${phrase(title)} AND artist:${phrase(first)}`;
    const url = `${SEARCH}?${new URLSearchParams({ query, fmt: "json", limit: "25" })}`;
    for (let left = TRIES; ; left--) {
      const response = await this.#inTurn(() => this.#get(url, signal)).catch((error: unknown) => {
        if (left > 1 && !signal.aborted) return null;
        throw error;
      });
      if (!response) continue;
      if (response.status === 503 && left > 1) {
        await response.body?.cancel();
        continue;
      }
      if (!response.ok) throw new Error(`Status ${response.status}`);
      const answer = await readBytes(response, MAX_ANSWER);
      return AnswerSchema.parse(JSON.parse(answer.toString("utf8"))).recordings;
    }
  }

  /** One after the other, with a pause after each. */
  #inTurn<T>(run: () => Promise<T>): Promise<T> {
    const turn = this.#last.then(run);
    this.#last = turn.then(
      () => this.pause(PAUSE_MS),
      () => this.pause(PAUSE_MS),
    );
    return turn;
  }

  #get(url: string, signal: AbortSignal): Promise<Response> {
    return this.fetcher(url, {
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(TRY_MS)]),
      headers: {
        accept: "application/json, image/jpeg",
        "user-agent": url.startsWith(SEARCH) ? TO_MUSICBRAINZ : TO_OTHERS,
      },
    });
  }

  async #cover(
    releases: Release[],
    signal: AbortSignal,
  ): Promise<{ release: Release | undefined; cover: Buffer | null }> {
    for (const release of releases.slice(0, MAX_ALBUMS)) {
      const cover = await this.#picture(
        `${COVERS}/${release["release-group"].id}/front-250`,
        signal,
      ).catch((error: unknown) => {
        // The name and the album are worth having without it.
        this.log.warn("cover lookup failed", { reason: describeError(error) });
        return null;
      });
      if (cover) return { release, cover };
    }
    return { release: releases[0], cover: null };
  }

  /** The archive sends us on to the computer that has the picture, and never out of its own house. */
  async #picture(start: string, signal: AbortSignal): Promise<Buffer | null> {
    let url = start;
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const response = await this.#get(url, signal);
      const next = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && next) {
        await response.body?.cancel();
        const to = new URL(next, url);
        if (to.protocol === "http:") to.protocol = "https:";
        const inside = to.hostname === "archive.org" || to.hostname.endsWith(".archive.org");
        if (to.protocol !== "https:" || to.port || to.username || !inside)
          throw new Error("Sent to another site");
        url = to.href;
        continue;
      }
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Status ${response.status}`);
      const jpeg = await readBytes(response, MAX_COVER);
      return isJpeg(jpeg) ? jpeg : null;
    }
    throw new Error("Sent on too often");
  }
}

export const isJpeg = (bytes: Uint8Array): boolean =>
  bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
