import { extractVideoId, type SongSummary } from "@fretsight/schema";
import { fileStem, titleFromFileName } from "./format.ts";

/** What somebody is about to add: a link, or a file. */
export type NewSong = { link: string } | { fileName: string; bytes: number };

/** Why a song looks like the new one, the surest reason first. */
export type SameAs = "video" | "file" | "name";
export interface Duplicate {
  song: SongSummary;
  same: SameAs;
}

/** Words that people add to the name of a song, and that say nothing about which song it is. */
const NOISE = "official|lyrics?|music|video|audio|visuali[sz]er|hd|hq|4k";
const ONLY_NOISE = new RegExp(`^(?:(?:${NOISE})\\b\\s*)+$`);
const IN_BRACKETS = /[([{]([^()[\]{}]*)[)\]}]/g;
/** Without brackets or a dash, "music" and "video" can be a part of the name. These cannot. */
const AT_THE_END =
  /(?<=\S)\s+(?:official(?: music| lyrics?)?(?: video| audio| visuali[sz]er)|(?:music|lyrics?) video|hd|hq|4k)$/;
const TRACK_NUMBER = /^\s*(?:\d{1,3}\s*[-._)]|0\d\s)\s*/;

/** The same for `01 - My Song (Official Video)` and `my song`. Live and acoustic versions stay apart. */
export function plainName(name: string): string {
  let plain = name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(TRACK_NUMBER, "")
    .replaceAll("_", " ")
    .replace(IN_BRACKETS, (group, inside: string) => (ONLY_NOISE.test(inside.trim()) ? " " : group))
    .trim();
  for (let before = ""; before !== plain;) {
    before = plain;
    const cut = Math.max(plain.lastIndexOf(" - "), plain.lastIndexOf("|"));
    if (cut > 0 && ONLY_NOISE.test(plain.slice(cut).replace(/^[\s|-]+/, "")))
      plain = plain.slice(0, cut).trim();
    plain = plain.replace(AT_THE_END, "");
  }
  return plain
    .replace(/['\u2019]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** `7_Lanterns.mp3` is track 7 or a song about seven lanterns, so both are looked for. */
function namesOfFile(fileName: string): string[] {
  return [fileStem(fileName), titleFromFileName(fileName)].map(plainName).filter(Boolean);
}

function namesOf({ title, artist, youtube }: SongSummary): Set<string> {
  const names = [title, ...(youtube ? [youtube.title] : [])];
  if (artist) names.push(`${artist} ${title}`, `${title} ${artist}`);
  return new Set(names.map(plainName).filter(Boolean));
}

/** The songs somebody has that look like the new one. A guess to ask about, never a reason to refuse. */
export function findDuplicates(songs: readonly SongSummary[], added: NewSong): Duplicate[] {
  const videoId = "link" in added ? extractVideoId(added.link) : null;
  const fileNames = "link" in added ? [] : namesOfFile(added.fileName);
  const sameAs = (song: SongSummary): SameAs | null => {
    if ("link" in added) return videoId && song.youtube?.videoId === videoId ? "video" : null;
    if (song.sourceBytes === added.bytes) return "file";
    const names = namesOf(song);
    return fileNames.some((name) => names.has(name)) ? "name" : null;
  };
  const order: SameAs[] = ["video", "file", "name"];
  return songs
    .flatMap((song) => {
      const same = sameAs(song);
      return same ? [{ song, same }] : [];
    })
    .toSorted((a, b) => order.indexOf(a.same) - order.indexOf(b.same));
}
