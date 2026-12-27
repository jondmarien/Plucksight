import { describe, expect, test } from "bun:test";
import { keyAt, keyFrom, keyName, keysOf, type SongKey, transposeTo } from "../src/lib/keys.ts";

const song = (tonic: string, mode: SongKey["mode"], transpose = 0) => ({
  key: { tonic, mode, confidence: 1 },
  transpose,
});

describe("keys by name", () => {
  test("are spelled the way players expect", () => {
    expect(
      keysOf("major")
        .map((key) => key.tonic)
        .join(" "),
    ).toBe("C Db D Eb E F F# G Ab A Bb B");
    expect(
      keysOf("minor")
        .map((key) => key.tonic)
        .join(" "),
    ).toBe("C C# D Eb E F F# G G# A Bb B");
  });

  test("can be read back, and nothing else can", () => {
    for (const key of [...keysOf("major"), ...keysOf("minor")])
      expect(keyFrom(keyName(key))).toEqual(key);
    expect(keyFrom("")).toBeNull();
    expect(keyFrom("H major")).toBeNull();
  });

  test("the way to a key is the shortest one from the recording", () => {
    expect(transposeTo(song("G", "major"), "A")).toBe(2);
    expect(transposeTo(song("G", "major"), "E")).toBe(-3);
    expect(transposeTo(song("G", "major"), "Db")).toBe(6);
    expect(transposeTo(song("G", "major"), "G")).toBe(0);
  });

  test("a song that is already moved still counts from its recording", () => {
    // Recorded in G and written in A.
    const moved = song("A", "major", 2);
    expect(keyAt(moved, 0)?.tonic).toBe("G");
    expect(keyAt(moved, 2)?.tonic).toBe("A");
    expect(transposeTo(moved, "G")).toBe(0);
    expect(transposeTo(moved, "Bb")).toBe(3);
  });

  test("choosing a key always ends in that key, from every key and transposition", () => {
    for (const mode of ["major", "minor"] as const)
      for (const from of keysOf(mode))
        for (const to of keysOf(mode))
          for (const transpose of [-12, -5, 0, 7, 12]) {
            const start = song(from.tonic, mode, transpose);
            const by = transposeTo(start, to.tonic);
            expect(keyAt(start, by)).toEqual(to);
            expect(Math.abs(by)).toBeLessThanOrEqual(6);
          }
  });

  test("a song without a key has nothing to choose from", () => {
    expect(keyAt({ key: null, transpose: 0 }, 3)).toBeNull();
    expect(transposeTo({ key: null, transpose: 0 }, "G")).toBe(0);
  });
});
