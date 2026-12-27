import webPackage from "../../apps/web/package.json" with { type: "json" };
import { expect, saved, scoreReady, test, toneWav, upload } from "../helpers.ts";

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
  await expect(page.getByTestId("redo-no-look-up")).toContainText("fill in the artist");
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
