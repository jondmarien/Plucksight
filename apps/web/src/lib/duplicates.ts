import {
  extractVideoId,
  type FileDetails,
  plainArtist,
  plainName,
  readVideoName,
  type SongSummary,
  type YouTubeInfo,
} from "@fretsight/schema";
import { fileStem, titleFromFileName } from "./format.ts";

/** What somebody is about to add, and what the video or the file says about itself. */
export type NewSong =
  | { link: string; video: YouTubeInfo | null }
  | {
      fileName: string;
      bytes: number;
      details: FileDetails | null;
      durationMs: number | null;
    };

/**
 * Why a song looks like the new one, the surest reason first. `song` has the same title and artist,
 * and so has `version`, but it is longer or shorter. `name` is only about how something is called.
 */
export type SameAs = "video" | "file" | "recording" | "song" | "version" | "name";
const ORDER: SameAs[] = ["video", "file", "recording", "song", "version", "name"];
export interface Duplicate {
  song: SongSummary;
  same: SameAs;
}

/** Files of one recording differ by a little silence. */
const SAME_LENGTH_MS = 3000;

interface Credit {
  title: string;
  artist: string | null;
}
interface Known {
  /** Names with nothing else to go by, such as the one of a file. */
  names: string[];
  credits: Credit[];
}

function knownOf(sources: (Credit | null)[], names: string[]): Known {
  const credits = sources.flatMap((source) => {
    const title = source ? plainName(source.title) : "";
    return title ? [{ title, artist: source?.artist ? plainArtist(source.artist) : null }] : [];
  });
  return { credits, names: names.map(plainName).filter(Boolean) };
}

const creditIn = (details: FileDetails | null): Credit | null =>
  details?.title ? { title: details.title, artist: details.artist } : null;

function aboutSong({ title, artist, youtube, fileDetails }: SongSummary): Known {
  const names = [title, ...(youtube ? [youtube.title] : [])];
  if (artist) names.push(`${artist} ${title}`, `${title} ${artist}`);
  if (fileDetails?.title) names.push(fileDetails.title);
  const sources = [{ title, artist }, creditIn(fileDetails), youtube && readVideoName(youtube)];
  return knownOf(sources, names);
}

function aboutNew(added: NewSong): Known {
  if ("link" in added)
    return knownOf(
      [added.video && readVideoName(added.video)],
      added.video ? [added.video.title] : [],
    );
  const credit = creditIn(added.details);
  // `7_Lanterns.mp3` is track 7 or a song about seven lanterns, so both are looked for.
  const names = [fileStem(added.fileName), titleFromFileName(added.fileName)];
  if (credit)
    names.push(credit.title, ...(credit.artist ? [`${credit.artist} ${credit.title}`] : []));
  return knownOf([credit], names);
}

/** `null` when there is nothing to compare, because one of the two does not say who plays. */
function sameCredit(a: Known, b: Known): boolean | null {
  const pairs = a.credits
    .filter(({ artist }) => artist)
    .flatMap((x) => b.credits.filter(({ artist }) => artist).map((y) => [x, y] as const));
  if (pairs.length === 0) return null;
  return pairs.some(([x, y]) => x.title === y.title && x.artist === y.artist);
}

/** The songs somebody has that look like the new one. A guess to ask about, never a reason to refuse. */
export function findDuplicates(songs: readonly SongSummary[], added: NewSong): Duplicate[] {
  const videoId = "link" in added ? extractVideoId(added.link) : null;
  const file = "link" in added ? null : added;
  const wanted = aboutNew(added);

  const sameAs = (song: SongSummary): SameAs | null => {
    if (videoId && song.youtube?.videoId === videoId) return "video";
    if (file && song.sourceBytes === file.bytes) return "file";
    const isrc = file?.details?.isrc;
    if (isrc && song.fileDetails?.isrc === isrc) return "recording";

    const known = aboutSong(song);
    const same = sameCredit(wanted, known);
    if (same) {
      const lengths = [file?.durationMs, song.durationMs] as const;
      const [a, b] = lengths;
      return a && b && Math.abs(a - b) > SAME_LENGTH_MS ? "version" : "song";
    }
    // Two artists can have a song of the same name.
    if (same === false) return null;
    return wanted.names.some((name) => known.names.includes(name)) ? "name" : null;
  };
  return songs
    .flatMap((song) => {
      const same = sameAs(song);
      return same ? [{ song, same }] : [];
    })
    .toSorted((a, b) => ORDER.indexOf(a.same) - ORDER.indexOf(b.same));
}
