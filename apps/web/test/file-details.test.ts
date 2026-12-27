import { expect, test } from "bun:test";
import { join } from "node:path";
import { readFileDetails } from "../src/lib/file-details.ts";

const fixture = (name: string) => Bun.file(join(import.meta.dir, "../../../fixtures/tagged", name));

test("reads what an MP3 and an M4A say about themselves", async () => {
  const details = {
    title: "Lantern Road",
    artist: "The Porch Swings feat. June",
    album: "Late Summer",
    year: 2024,
  };
  const mp3 = await readFileDetails(fixture("lantern-road.mp3"));
  expect(mp3.details).toEqual({ ...details, isrc: "QZABC2400001" });
  const m4a = await readFileDetails(fixture("lantern-road.m4a"));
  expect(m4a.details).toEqual({ ...details, isrc: null });
  for (const { durationMs, picture } of [mp3, m4a]) {
    expect(Math.abs((durationMs ?? 0) - 3000)).toBeLessThan(100);
    expect(picture?.type).toBe("image/jpeg");
    expect([...new Uint8Array(await picture!.arrayBuffer()).slice(0, 2)]).toEqual([0xff, 0xd8]);
  }
});

test("a file that says nothing, or is no recording at all, is fine", async () => {
  const nothing = { details: null, durationMs: null, picture: null };
  expect(await readFileDetails(new Blob(["not a song"]))).toEqual(nothing);
  expect(await readFileDetails(new Blob([]))).toEqual(nothing);
});

test("what programs write when they do not know is not a name", async () => {
  // The oldest kind of tag: 128 bytes at the end of an MP3.
  const old = (title: string, artist: string): Blob => {
    const bytes = new Uint8Array(128);
    const put = (text: string, at: number) => bytes.set(new TextEncoder().encode(text), at);
    put("TAG", 0);
    put(title, 3);
    put(artist, 33);
    return new Blob([mpeg, bytes]);
  };
  const whole = new Uint8Array(await fixture("lantern-road.mp3").arrayBuffer());
  // Behind the tag at the start, whose length is written in groups of seven bits.
  const size = whole.slice(6, 10).reduce((sum, byte) => sum * 128 + byte, 0);
  const mpeg = whole.slice(10 + size);
  expect((await readFileDetails(old("Track 07", "Unknown Artist"))).details).toBeNull();
  expect((await readFileDetails(old("Tracks", "June"))).details).toMatchObject({
    title: "Tracks",
    artist: "June",
  });
});
