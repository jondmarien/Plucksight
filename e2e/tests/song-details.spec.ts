import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, scoreReady, test } from "../helpers.ts";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, "../../fixtures/tagged", name));

const choose = async (page: Page, name: string, buffer: Buffer) => {
  await page.goto("/new");
  await page.getByTestId("file-input").setInputFiles({ name, mimeType: "audio/mpeg", buffer });
};

test("a file brings its title, artist, album and cover, and is known by them", async ({
  player: page,
}) => {
  await choose(page, "x7f3.mp3", fixture("lantern-road.mp3"));
  await scoreReady(page);
  const first = page.url();
  await expect(page.getByTestId("song-title")).toHaveText("Lantern Road");
  await page.getByTestId("open-about").click();
  await expect(page.getByTestId("details-artist")).toHaveValue("The Porch Swings feat. June");
  await expect(page.getByTestId("file-details")).toContainText("Late Summer, 2024");
  // Renamed, so that only what came with the file can give it away.
  await page.getByTestId("details-title").fill("Our song");
  await page.getByTestId("details-artist").fill("");
  await page.getByTestId("details-save").click();
  await expect(page.getByTestId("song-title")).toHaveText("Our song");

  await page.goto("/");
  const cover = page
    .getByTestId("song-row")
    .filter({ hasText: "Our song" })
    .getByTestId("song-cover");
  // Drawn, and made smaller by the browser before it was sent.
  await expect
    .poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(320);

  await choose(page, "another name.m4a", fixture("lantern-road.m4a"));
  const dialog = page.getByTestId("duplicate-dialog");
  // The stand-in worker says of every song that it lasts 41 seconds.
  await expect(dialog).toContainText("Same song, another length");
  await dialog.getByRole("link", { name: "Open it" }).click();
  await expect(page).toHaveURL(first);

  // Another upload of the song on YouTube, whose name is looked up before it is added.
  await page.route(/\/api\/songs\/youtube\/info$/, (route) =>
    route.fulfill({
      json: {
        videoId: "bbbbbbbbbbb",
        title: "The Porch Swings - Lantern Road (Official Video)",
        channel: "PorchSwingsVEVO",
      },
    }),
  );
  await page.goto("/new");
  await page.getByTestId("youtube-url").fill("https://youtu.be/bbbbbbbbbbb");
  await page.getByTestId("youtube-submit").click();
  await expect(dialog).toContainText("Same song and artist");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("youtube-submit")).toBeEnabled();

  // It can get back the name it came with. There is nothing to look up: it has a cover and an artist.
  await page.goto(first);
  await page.getByTestId("open-redo").click();
  const redo = page.getByTestId("redo-dialog");
  await expect(redo).toContainText("Call it Lantern Road by The Porch Swings feat. June");
  await expect(page.getByTestId("redo-look-up")).toHaveCount(0);
  await page.getByTestId("confirm-redo").click();
  await scoreReady(page);
  await expect(page.getByTestId("song-title")).toHaveText("Lantern Road");
});
