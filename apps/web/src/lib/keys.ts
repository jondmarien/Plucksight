import type { SongAnalysis } from "@fretsight/schema";
import { pitchClass, transposeSymbol } from "@fretsight/score";

export type SongKey = NonNullable<SongAnalysis["key"]>;
type Mode = SongKey["mode"];

export const keyName = ({ tonic, mode }: Pick<SongKey, "tonic" | "mode">): string =>
  `${tonic} ${mode}`;

/** The twelve keys of a mode from C upwards, spelled the way players expect: Eb, but C# minor. */
export function keysOf(mode: Mode): Pick<SongKey, "tonic" | "mode">[] {
  const minor = mode === "minor" ? "m" : "";
  return Array.from({ length: 12 }, (_, i) => ({
    tonic: transposeSymbol(`C${minor}`, i).slice(0, minor ? -1 : undefined),
    mode,
  }));
}

/** Reads `keyName` back. Null for anything else. */
export function keyFrom(name: string): Pick<SongKey, "tonic" | "mode"> | null {
  return [...keysOf("major"), ...keysOf("minor")].find((key) => keyName(key) === name) ?? null;
}

/** The key that the music is written in after transposing the recording by this much. */
export function keyAt(song: Pick<SongAnalysis, "key" | "transpose">, transpose: number) {
  if (!song.key) return null;
  const pitch = pitchClass(song.key.tonic) + transpose - song.transpose;
  return keysOf(song.key.mode)[((pitch % 12) + 12) % 12] ?? null;
}

/** The shortest way from the recording to a key: at most 5 semitones down or 6 up. */
export function transposeTo(song: Pick<SongAnalysis, "key" | "transpose">, tonic: string): number {
  const recorded = keyAt(song, 0);
  if (!recorded) return 0;
  const up = (pitchClass(tonic) - pitchClass(recorded.tonic) + 12) % 12;
  return up > 6 ? up - 12 : up;
}
