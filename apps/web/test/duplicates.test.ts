import { describe, expect, test } from "bun:test";
import type { SongSummary } from "@fretsight/schema";
import { findDuplicates, plainName } from "../src/lib/duplicates.ts";

const song = (values: Partial<SongSummary>): SongSummary => ({
  id: "s1",
  title: "Porch Light",
  artist: null,
  status: "ready",
  source: "upload",
  youtube: null,
  durationMs: 41_250,
  error: null,
  job: null,
  madeWith: null,
  sourceBytes: null,
  createdAt: 1,
  updatedAt: 1,
  ...values,
});
const video = { videoId: "dQw4w9WgXcQ", title: "Porch Light (Official Video)", channel: "Demo" };
const file = (title: string, bytes = 1000) => ({ title, bytes });

describe("the plain name of a song", () => {
  test("leaves out what says nothing about which song it is", () => {
    for (const name of [
      "Porch Light",
      "porch-light",
      "01 - Porch Light",
      "Porch Light (Official Video)",
      "Porch Light [Official Music Video] HD",
      "Porch Light (Lyrics)",
      "Porch Light - Official Lyric Video",
    ])
      expect(plainName(name)).toBe("porch light");
    expect(plainName("Caf\u00e9 Don\u2019t")).toBe("cafe dont");
  });

  test("keeps what does", () => {
    expect(plainName("Porch Light (Live)")).toBe("porch light live");
    expect(plainName("7 Lanterns")).toBe("7 lanterns");
    expect(plainName("Video Star")).toBe("video star");
    expect(plainName("Music for a Porch")).toBe("music for a porch");
    expect(plainName("\u6708\u306e\u6b4c")).toBe("\u6708\u306e\u6b4c");
  });
});

describe("songs that are there already", () => {
  test("the same video is found in every kind of link", () => {
    const songs = [song({ youtube: video })];
    for (const link of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10",
      "https://youtu.be/dQw4w9WgXcQ",
      "youtube.com/shorts/dQw4w9WgXcQ",
    ])
      expect(findDuplicates(songs, { link })).toMatchObject([{ same: "video" }]);
    expect(findDuplicates(songs, { link: "https://youtu.be/aaaaaaaaaaa" })).toEqual([]);
  });

  test("the same file is found by its size, whatever it is called now", () => {
    const songs = [song({ title: "Renamed", sourceBytes: 1000 })];
    expect(findDuplicates(songs, file("Porch Light"))).toMatchObject([{ same: "file" }]);
    expect(findDuplicates(songs, file("Porch Light", 1001))).toEqual([]);
  });

  test("the same name is found with and without the artist, and by the name of the video", () => {
    const named = song({ artist: "The Lanterns" });
    for (const name of ["porch light", "The Lanterns - Porch Light", "Porch Light - The Lanterns"])
      expect(findDuplicates([named], file(name))).toMatchObject([{ same: "name" }]);
    expect(findDuplicates([named], file("Someone Else - Porch Light"))).toEqual([]);
    const fromVideo = song({ title: "Our song", youtube: video });
    expect(findDuplicates([fromVideo], file("Porch Light"))).toHaveLength(1);
  });

  test("the surest reason comes first", () => {
    const songs = [song({ id: "name" }), song({ id: "file", title: "Other", sourceBytes: 1000 })];
    expect(findDuplicates(songs, file("Porch Light")).map((found) => found.song.id)).toEqual([
      "file",
      "name",
    ]);
  });

  test("names without a letter are not all the same", () => {
    expect(findDuplicates([song({ title: "!!!" })], file("???"))).toEqual([]);
  });
});
