import { describe, expect, test } from "bun:test";
import type { FileDetails, SongSummary } from "@fretsight/schema";
import { findDuplicates } from "../src/lib/duplicates.ts";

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
  fileDetails: null,
  cover: null,
  createdAt: 1,
  updatedAt: 1,
  ...values,
});
const video = { videoId: "dQw4w9WgXcQ", title: "Porch Light (Official Video)", channel: "Demo" };
const file = (name: string, bytes = 1000) => ({
  fileName: `${name}.mp3`,
  bytes,
  details: null,
  durationMs: null,
});
const tags = (values: Partial<FileDetails>): FileDetails => ({
  title: null,
  artist: null,
  album: null,
  year: null,
  isrc: null,
  ...values,
});

describe("songs that are there already", () => {
  test("the same video is found in every kind of link", () => {
    const songs = [song({ youtube: video })];
    for (const link of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10",
      "https://youtu.be/dQw4w9WgXcQ",
      "youtube.com/shorts/dQw4w9WgXcQ",
    ])
      expect(findDuplicates(songs, { link, video: null })).toMatchObject([{ same: "video" }]);
    expect(findDuplicates(songs, { link: "https://youtu.be/aaaaaaaaaaa", video: null })).toEqual(
      [],
    );
    // A mix that was started from the video, now at another one.
    const mix = "https://www.youtube.com/watch?v=aaaaaaaaaaa&list=RDdQw4w9WgXcQ";
    expect(findDuplicates(songs, { link: mix, video: null })).toEqual([]);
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

  test("a number in front can be of the track or of the name", () => {
    for (const name of ["01_Porch_Light", "7_Porch_Light", "01 Porch Light", "1. Porch Light"])
      expect(findDuplicates([song({})], file(name))).toMatchObject([{ same: "name" }]);
    expect(findDuplicates([song({ title: "7 Lanterns" })], file("7_Lanterns"))).toHaveLength(1);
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

  const swings = { title: "Lantern Road", artist: "The Porch Swings" };
  const tagged = (details: Partial<FileDetails>, durationMs: number | null = null) => ({
    ...file("x7f3", 5),
    details: tags(details),
    durationMs,
  });

  test("the tags count, whatever the file is called and how it was packed", () => {
    const known = song({ ...swings, durationMs: 200_000 });
    const added = tagged({ title: "Lantern Road (Remastered)", artist: "Porch Swings feat. June" });
    expect(findDuplicates([known], added)).toMatchObject([{ same: "song" }]);
    expect(findDuplicates([known], { ...added, durationMs: 201_500 })).toMatchObject([
      { same: "song" },
    ]);
    expect(findDuplicates([known], { ...added, durationMs: 260_000 })).toMatchObject([
      { same: "version" },
    ]);
  });

  test("a song that was renamed is found by the tags it came with", () => {
    const renamed = song({ title: "Our song", artist: null, fileDetails: tags(swings) });
    expect(findDuplicates([renamed], tagged(swings))).toMatchObject([{ same: "song" }]);
  });

  test("so is one whose file had a title and nothing else", () => {
    const known = tags({ title: "Lantern Road" });
    const renamed = song({ title: "Our song", fileDetails: known });
    expect(findDuplicates([renamed], tagged(known))).toMatchObject([{ same: "name" }]);
  });

  test("one code is one recording", () => {
    const isrc = "QZABC2400001";
    const known = song({ title: "Our song", fileDetails: tags({ isrc }) });
    expect(findDuplicates([known], tagged({ isrc }))).toMatchObject([{ same: "recording" }]);
    expect(findDuplicates([known], tagged({ isrc: "QZABC2400002" }))).toEqual([]);
  });

  test("another artist's song of the same name is another song", () => {
    const known = song(swings);
    const other = { title: "Lantern Road", artist: "Someone Else" };
    expect(findDuplicates([known], tagged(other))).toEqual([]);
    expect(findDuplicates([known], { ...tagged(other), fileName: "Lantern Road.mp3" })).toEqual([]);
    // Without an artist nobody can tell, so it is asked.
    expect(findDuplicates([known], tagged({ title: "Lantern Road" }))).toMatchObject([
      { same: "name" },
    ]);
  });

  test("another video, or a file, of a song that is there is found by what YouTube says", () => {
    const link = "https://youtu.be/bbbbbbbbbbb";
    const uploaded = song(swings);
    const at = (title: string, channel: string) => ({
      link,
      video: { videoId: "bbbbbbbbbbb", title, channel },
    });
    const official = at("The Porch Swings - Lantern Road (Official Video)", "PorchSwingsVEVO");
    expect(findDuplicates([uploaded], official)).toMatchObject([{ same: "song" }]);
    const fan = at("The Porch Swings - Lantern Road [Lyrics]", "Somebody");
    expect(findDuplicates([uploaded], fan)).toMatchObject([{ same: "name" }]);
    const fromVideo = song({ title: "Mine", youtube: official.video });
    expect(findDuplicates([fromVideo], tagged(swings))).toMatchObject([{ same: "song" }]);
    expect(findDuplicates([uploaded], at("Something Else", "PorchSwingsVEVO"))).toEqual([]);
  });
});
