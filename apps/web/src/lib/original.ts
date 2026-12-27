import type { Arrangement, SongAnalysis } from "@fretsight/schema";

/** The first version of the tab, which every song has. */
export function originalOf(song: Pick<SongAnalysis, "arrangements">): Arrangement {
  const original = song.arrangements.find(({ id }) => id === "original");
  if (!original) throw new Error("A song without an original version");
  return original;
}

/** The worker gives another name to a part that it made for the guitar because nobody played one. */
export const isMadeForGuitar = (song: Pick<SongAnalysis, "arrangements">): boolean =>
  originalOf(song).name !== "Original";
