import type { SongSummary } from "@fretsight/schema";

/** What somebody is about to add: a link, or a file. */
export type NewSong = { link: string } | { title: string; bytes: number };

/** Why a song looks like the new one, the surest reason first. */
export type SameAs = "video" | "file" | "name";
export interface Duplicate {
  song: SongSummary;
  same: SameAs;
}

/** Words that people add to the name of a song, and that say nothing about which song it is. */
const NOISE =
  /\b(official|lyrics?|music|hd|hq|4k)\b(?=.*\b(video|audio|visuali[sz]er|lyrics?|hd|hq|4k)\b)|\b(official )?(video|audio|visuali[sz]er|lyrics?|hd|hq|4k)$/g;

/** The same for `01 - My Song (Official Video)` and `my song`. Live and acoustic versions stay apart. */
export function plainName(name: string): string {
  let plain = name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/^\s*\d{1,3}\s*[-._)]\s*/, "")
    .replace(/['\u2019]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  for (let before = ""; before !== plain;) {
    before = plain;
    plain = plain.replace(NOISE, "").replace(/\s+/g, " ").trim();
  }
  return plain;
}

function namesOf({ title, artist, youtube }: SongSummary): Set<string> {
  const names = [title, ...(youtube ? [youtube.title] : [])];
  if (artist) names.push(`${artist} ${title}`, `${title} ${artist}`);
  return new Set(names.map(plainName).filter(Boolean));
}

/** The songs somebody has that look like the new one. A guess to ask about, never a reason to refuse. */
export function findDuplicates(songs: readonly SongSummary[], added: NewSong): Duplicate[] {
  const sameAs = (song: SongSummary): SameAs | null => {
    // An id is 11 characters that mean nothing, so it cannot be in a link by chance.
    if ("link" in added)
      return song.youtube && added.link.includes(song.youtube.videoId) ? "video" : null;
    if (song.sourceBytes === added.bytes) return "file";
    return namesOf(song).has(plainName(added.title)) ? "name" : null;
  };
  const order: SameAs[] = ["video", "file", "name"];
  return songs
    .flatMap((song) => {
      const same = sameAs(song);
      return same ? [{ song, same }] : [];
    })
    .toSorted((a, b) => order.indexOf(a.same) - order.indexOf(b.same));
}
