import webPackage from "../../apps/web/package.json" with { type: "json" };
import { expect, makeAdmin, saved, scoreReady, signUp, test, toneWav, upload } from "../helpers.ts";

const { version } = webPackage;

test("a song can be worked out again, and loses the changes to its tab", async ({
  songPage: page,
}) => {
  const facts = page.getByTestId("open-about");
  await facts.click();
  await expect(page.getByTestId("made-with")).toHaveText(`Made with ${version}`);
  await page.getByTestId("details-title").fill("My own title");
  await page.getByTestId("details-artist").fill("June");
  await page.getByTestId("details-key").selectOption("F# minor");
  await saved(page, () => page.getByTestId("details-save").click());
  await expect(facts).toContainText("F# minor");

  // Nothing is sent to MusicBrainz from here. It is busy, which happens often.
  let asked = 0;
  await page.route(/\/look-up$/, (route) => {
    asked++;
    return route.fulfill({
      status: 502,
      json: { error: { code: "lookup_unavailable", message: "busy" } },
    });
  });
  await page.getByTestId("open-redo").click();
  await expect(page.getByTestId("redo-version")).toContainText(version);
  await expect(page.getByTestId("redo-name")).toHaveCount(0);
  await page.getByTestId("confirm-redo").click();
  await expect(page.getByTestId("redo-dialog").getByRole("alert")).toContainText("often busy");
  await page.getByTestId("redo-look-up").uncheck();
  await page.getByTestId("confirm-redo").click();
  await expect(page.getByTestId("song-status")).toContainText("the old one is kept");
  await scoreReady(page);
  await expect(facts).toContainText("A major");
  await expect(page.getByTestId("song-title")).toHaveText("My own title");
  await expect(page.getByTestId("play")).toBeEnabled();
  expect(asked).toBe(1);
});

test("on a phone it is in what there is to know about the song", async ({ songPage: page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("open-redo")).toBeHidden();
  await page.getByTestId("open-about").click();
  await page.getByTestId("details-redo").click();
  // It only asks who plays it. With that there is enough to look the song up.
  await expect(page.getByTestId("redo-look-up")).toHaveCount(0);
  await page.getByTestId("redo-artist").fill("June");
  await expect(page.getByTestId("redo-look-up")).toBeChecked();
  await page.getByTestId("redo-artist").fill(" ");
  await expect(page.getByTestId("redo-look-up")).toHaveCount(0);
  await page.getByRole("button", { name: "Keep this tab" }).click();
  await expect(page.getByTestId("redo-dialog")).toHaveCount(0);
  await expect(page.getByTestId("score-sheet")).toBeVisible();
});

test("a song that is there already is noticed before it is sent", async ({ player: page }) => {
  // Its own length, so that no other test has sent the same file.
  const buffer = toneWav(2.75);
  await upload(page, "Copper Kettle.wav", buffer);
  await scoreReady(page);
  const first = page.url();

  const choose = async (name: string, bytes: Buffer) => {
    await page.goto("/new");
    await page
      .getByTestId("file-input")
      .setInputFiles({ name, mimeType: "audio/wav", buffer: bytes });
  };
  const dialog = page.getByTestId("duplicate-dialog");
  await choose("another name.wav", buffer);
  await expect(dialog).toContainText("Same file");
  await expect(page.getByTestId("duplicate-version")).toHaveText(`Made with ${version}`);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(page.url()).toContain("/new");

  await choose("01_copper_kettle_(Official_Audio).wav", toneWav(2.5));
  await expect(dialog).toContainText("Same name");
  await dialog.getByRole("link", { name: "Open it" }).click();
  await expect(page).toHaveURL(first);

  await choose("Copper Kettle.wav", buffer);
  await page.getByTestId("add-duplicate").click();
  await page.waitForURL((url) => url.pathname.startsWith("/songs/") && url.href !== first);
  // Only a few songs can be in progress at a time, and the next test needs one of those places.
  await scoreReady(page);
});

test("somebody says who plays it, and the song is looked up with that", async ({
  songPage: page,
}) => {
  const api = page.url().replace("/songs/", "/api/songs/");
  const asked: unknown[] = [];
  let redone = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/redo")) redone++;
  });
  let answer: () => void = () => undefined;
  let held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/api\/songs\/[^/]+\/look-up$/, async (route) => {
    const song = (await (await page.request.get(api)).json()) as { artist: string | null };
    asked.push(song.artist);
    await held;
    await route.fulfill({ json: song });
  });
  await page.getByTestId("open-redo").click();
  await page.getByTestId("redo-artist").fill("The Porch Swings");
  await page.getByTestId("confirm-redo").click();
  await expect(page.getByTestId("redo-dialog").getByRole("status")).toContainText("often busy");
  // Changed their mind while it was looked up: the tab stays.
  await page.getByRole("button", { name: "Keep this tab" }).click();
  const answered = page.waitForResponse(/\/look-up$/);
  answer();
  await answered;
  await page.getByTestId("open-redo").click();
  await expect(page.getByTestId("redo-artist")).toHaveCount(0);
  expect(redone).toBe(0);

  held = new Promise<void>((resolve) => (answer = resolve));
  await page.getByTestId("confirm-redo").click();
  await expect(page.getByTestId("redo-dialog").getByRole("status")).toContainText("often busy");
  answer();
  await expect(page.getByTestId("song-status")).toContainText("the old one is kept");
  await scoreReady(page);
  await page.getByTestId("open-about").click();
  await expect(page.getByTestId("details-artist")).toHaveValue("The Porch Swings");
  expect(asked).toEqual(["The Porch Swings", "The Porch Swings"]);
  expect(redone).toBe(1);
});

test("without its recording, a song takes what is found for the new file", async ({ page }) => {
  await signUp(page);
  await expect(page.getByTestId("library-empty")).toBeVisible();
  await makeAdmin(page);
  await upload(page, "Track 07.wav");
  await scoreReady(page);
  const song = page.url();
  await page.goto("/settings");
  const stored = page.getByTestId("stored-song").filter({ hasText: "Track 07" });
  await page.getByTestId("storage-user").filter({ has: stored }).locator("summary").click();
  await stored.getByTestId("remove-audio").click();
  await page.getByTestId("confirm-remove-audio").click();
  await expect(stored).toHaveCount(0);

  await page.goto(song);
  await scoreReady(page);
  const cover = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 250;
    canvas.getContext("2d")!.fillRect(0, 0, 250, 250);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const asked: unknown[] = [];
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/api\/songs\/look-up$/, async (route) => {
    asked.push(route.request().postDataJSON());
    await held;
    const found = {
      title: "Lantern Road",
      artist: "The Porch Swings",
      album: "Late Summer",
      year: 2004,
      cover,
    };
    await route.fulfill({ json: { found } });
  });
  await page.getByTestId("open-redo").click();
  const dialog = page.getByTestId("redo-dialog");
  await expect(dialog).toContainText("The recording is no longer stored here");
  await page.getByTestId("redo-artist").fill("the porch swings");
  await dialog.getByTestId("attach-audio").click();
  await page
    .getByTestId("attach-audio-input")
    .setInputFiles({ name: "again.wav", mimeType: "audio/wav", buffer: toneWav() });
  await expect(dialog.getByRole("status")).toContainText("often busy");
  answer();
  await expect(page.getByTestId("song-title")).toHaveText("Lantern Road", { timeout: 45_000 });
  await scoreReady(page);
  expect(asked).toMatchObject([{ title: "Track 07", artist: "the porch swings" }]);
  await page.getByTestId("open-about").click();
  await expect(page.getByTestId("details-artist")).toHaveValue("The Porch Swings");
  await expect(page.getByTestId("file-details")).toContainText("Late Summer, 2004");
  await page.goto("/");
  await expect(page.getByTestId("song-row").getByTestId("song-cover")).toBeVisible();
});

test("it says when the new tab comes without what Plucky did", async ({ songPage: page }) => {
  await page.route(/\/api\/songs\/[^/]+$/, async (route) => {
    const song = (await (await route.fetch()).json()) as object;
    await route.fulfill({ json: { ...song, astra: { outcome: "used", costUsd: 0.1, tips: [] } } });
  });
  await page.reload();
  await scoreReady(page);
  await page.getByTestId("open-redo").click();
  const loses = page.getByTestId("redo-loses-check");
  await expect(loses).toContainText("Part A and Part B");
  await expect(page.getByTestId("redo-version")).not.toContainText("much the same");
  const api = page.url().replace("/songs/", "/api/songs/");
  // Going there while the song is looked up keeps the tab, like closing the dialog does.
  let redone = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/redo")) redone++;
  });
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/look-up$/, async (route) => {
    await held;
    await route.fulfill({ json: (await (await page.request.get(api)).json()) as object });
  });
  await page.getByTestId("redo-artist").fill("June");
  await page.getByTestId("confirm-redo").click();
  await expect(page.getByTestId("redo-dialog").getByRole("status")).toContainText("often busy");
  await loses.getByRole("link", { name: "set one up in Settings" }).click();
  await expect(page).toHaveURL(/\/settings/);
  const answered = page.waitForResponse(/\/look-up$/);
  answer();
  await answered;
  await page.waitForTimeout(300);
  expect(redone).toBe(0);
});
