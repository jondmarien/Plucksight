import { describe, expect, test } from "bun:test";
import {
  knownName,
  plainArtist,
  plainName,
  possibleCredits,
  readVideoName,
  songInVideo,
  withoutExtras,
} from "../src/index.ts";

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
      "Porch Light | Official Audio",
      "Porch Light Official Music Video HD",
      "Porch Light (feat. June)",
      "Porch Light ft. June",
      "Porch Light - 2011 Remaster",
      "Porch Light (Remastered 2011)",
      "01 Porch Light",
      "01_Porch_Light_(Official_Video)",
    ])
      expect(plainName(name)).toBe("porch light");
    expect(plainName("Caf\u00e9 Don\u2019t")).toBe("cafe dont");
  });

  test("keeps what does", () => {
    expect(plainName("Porch Light (Live)")).toBe("porch light live");
    expect(plainName("7 Lanterns")).toBe("7 lanterns");
    expect(plainName("Video Star")).toBe("video star");
    expect(plainName("Music for a Porch")).toBe("music for a porch");
    expect(plainName("Music for a Porch (Official Video)")).toBe("music for a porch");
    expect(plainName("Porch Music")).toBe("porch music");
    expect(plainName("Official Video")).toBe("official video");
    expect(plainName("\u6708\u306e\u6b4c")).toBe("\u6708\u306e\u6b4c");
  });

  test("for showing, the name itself stays as it was written", () => {
    expect(withoutExtras("Porch Light, Pt. 2 (Official Video)")).toBe("Porch Light, Pt. 2");
  });
});

test("the first artist is the one that counts", () => {
  for (const artist of ["The Porch Swings", "Porch Swings feat. June", "the porch swings & June"])
    expect(plainArtist(artist)).toBe("porch swings");
  expect(plainArtist("The The")).toBe("the");
  expect(plainArtist("&")).toBe("");
});

describe("song and artist from a video", () => {
  const read = (title: string, channel: string) => {
    const { title: song, artist } = readVideoName({ title, channel });
    return [song, artist];
  };
  test("are taken apart when the channel is the artist", () => {
    for (const channel of ["The Porch Swings", "PorchSwingsVEVO", "Porch Swings Official"])
      expect(read("The Porch Swings - Lantern Road (Official Video)", channel)).toEqual([
        "Lantern Road",
        "The Porch Swings",
      ]);
    expect(read("Lantern Road - The Porch Swings", "The Porch Swings")).toEqual([
      "Lantern Road",
      "The Porch Swings",
    ]);
    expect(read("Lantern Road - Live", "The Porch Swings - Topic")).toEqual([
      "Lantern Road - Live",
      "The Porch Swings",
    ]);
  });
  test("a dash in the name of the song stays there", () => {
    expect(read("Lantern Road - Live - June", "June")).toEqual(["Lantern Road - Live", "June"]);
    expect(read("June - Lantern Road \u2013 Live", "June")).toEqual([
      "Lantern Road \u2013 Live",
      "June",
    ]);
    // Either could be the artist.
    expect(read("June - Lantern Road - June", "June")).toEqual([
      "June - Lantern Road - June",
      null,
    ]);
    expect(read("June - June", "June")).toEqual(["June", "June"]);
  });
  test("the whole name of a channel counts, also when it ends like many others", () => {
    expect(read("The Porch Band - Lantern Road", "The Porch Band")).toEqual([
      "Lantern Road",
      "The Porch Band",
    ]);
    expect(read("June - It's Official (Official Video)", "June")).toEqual([
      "It's Official",
      "June",
    ]);
  });
  test("are left alone on any other channel", () => {
    for (const [title, channel] of [
      ["The Porch Swings - Lantern Road", "Somebody"],
      ["Lantern Road", "The Porch Swings"],
      ["Lantern Road", "Various Artists - Topic"],
      ["A - B", ""],
    ] as const)
      expect(read(title, channel)).toEqual([title, null]);
  });
});

test("what a song is called by its file comes before its video, and only if it is news", () => {
  const song = { title: "Our song", artist: null, fileDetails: null, youtube: null };
  const youtube = { title: "June - Lantern Road (Official Video)", channel: "June" };
  const fileDetails = { title: "Lantern Road", artist: "The Porch Swings" };
  expect(knownName(song)).toBeNull();
  expect(knownName({ ...song, youtube })).toEqual({ title: "Lantern Road", artist: "June" });
  expect(knownName({ ...song, youtube, fileDetails })).toEqual(fileDetails);
  expect(knownName({ ...song, ...fileDetails, fileDetails })).toBeNull();
  expect(knownName({ ...song, youtube: { ...youtube, channel: "Somebody" } })).toBeNull();
  // A file without an artist does not take away the one that is there.
  expect(
    knownName({ ...song, artist: "June", fileDetails: { title: "Lantern Road", artist: null } }),
  ).toEqual({ title: "Lantern Road", artist: "June" });
  // Nor does one without a title take away that.
  const artistOnly = { title: null, artist: "June" };
  expect(knownName({ ...song, fileDetails: artistOnly })).toEqual({
    title: "Our song",
    artist: "June",
  });
  expect(knownName({ ...song, youtube, fileDetails: artistOnly })).toEqual({
    title: "Lantern Road",
    artist: "June",
  });
});

describe("the song that YouTube names in a video", () => {
  const facts = { title: "Lantern Road", artist: "The Porch Swings", album: "Late Summer" };
  const inVideo = (title: string, channel: string, other: object = {}) =>
    songInVideo({ title, channel }, { ...facts, ...other });

  test("is sure when the video or its channel names the artist too", () => {
    for (const [title, channel] of [
      ["Lantern Road", "The Porch Swings - Topic"],
      ["The Porch Swings - Lantern Road (Official Video)", "PorchSwingsVEVO"],
      ["The Porch Swings - Lantern Road [HD]", "Somebody else"],
      ["Lantern Road (Official Video)", "Porch Swings Official"],
    ] as const)
      expect(inVideo(title, channel)).toEqual({ facts, isSure: true });
    expect(inVideo("Lantern Road", "Good Old Songs")).toEqual({ facts, isSure: false });
    // The channel can be of any of them.
    const both = { artist: "The Porch Swings, June" };
    for (const [title, channel] of [
      ["Lantern Road", "The Porch Swings - Topic"],
      ["Lantern Road", "June - Topic"],
      ["June - Lantern Road", "June"],
      ["The Porch Swings & June: Lantern Road (Lyric Video)", "Good Old Songs"],
      ["Lantern Road (feat. June)", "The Porch Swings"],
    ] as const)
      expect(inVideo(title, channel, both)?.isSure).toBe(true);
    // These words can be in the name itself.
    const named = { title: "Cover Me", artist: "Earth, Wind and Porch" };
    expect(
      inVideo("Earth, Wind and Porch - Cover Me", "Earth, Wind and Porch", named)?.isSure,
    ).toBe(true);
  });

  test("is not taken from music in the background, a cover or somebody else's song", () => {
    for (const [title, channel] of [
      ["My week on the farm", "The Porch Swings"],
      ["Lantern Roads of Europe", "Travels"],
      ["Lantern Road - The Porch Swings (cover by June)", "June"],
      ["How to play Lantern Road by The Porch Swings", "June"],
      ["The Porch Swings - Lantern Road KARAOKE", "Sing"],
      ["Copper Kettle - Lantern Road", "Copper Kettle"],
      ["The Porch Swings - Lantern Road, Pt. 2", "The Porch Swings"],
      ["Lantern Road (Live in June)", "The Porch Swings"],
      ["Evening on Lantern Road", "The Porch Swings - Topic"],
    ] as const)
      expect(inVideo(title, channel)).toBeNull();
    expect(inVideo("Lantern Road", "The Porch Swings - Topic", { title: null })).toBeNull();
    expect(inVideo("Lantern Road", "The Porch Swings - Topic", { artist: null })).toBeNull();
  });
});

test("a name is only looked up with somebody who plays it", () => {
  expect(possibleCredits({ title: "Lantern Road (Lyrics)", artist: "June" })).toEqual([
    { title: "Lantern Road", artist: "June" },
  ]);
  expect(possibleCredits({ title: "June - Lantern Road", artist: null })).toEqual([
    { title: "Lantern Road", artist: "June" },
    { title: "June", artist: "Lantern Road" },
  ]);
  expect(possibleCredits({ title: "Lantern Road", artist: null })).toEqual([]);
});
