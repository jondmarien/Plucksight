import type { Page } from "@playwright/test";
import { expect, makeAdmin, scoreReady, signUp, test, toneWav, upload } from "../helpers.ts";

test("only the admin can invite, and the link fills in the code", async ({ page, browser }) => {
  await signUp(page);
  await expect(page.getByTestId("library-empty")).toBeVisible();
  await makeAdmin(page);
  await page.goto("/invites");
  await page.getByTestId("create-invite").click();
  const link = await page.getByRole("textbox", { name: "Invite link" }).inputValue();
  expect(link).toMatch(/\/sign-up#[\w-]{40,}$/);

  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(link);
  await expect(guest.getByTestId("invite-code")).toHaveValue(link.split("#")[1]!);
  await context.close();
});

/** In the storage list a long title hides neither itself nor the artist. Needs an admin with a song. */
async function longNamesFit(page: Page): Promise<void> {
  const artist = "The Lanterns of the Quiet Harbour";
  await page.route(/\/api\/storage$/, async (route) => {
    const response = await route.fetch();
    const users = (await response.json()) as { songs: object[] }[];
    const title =
      "Porch Light and Other Songs for a Long Evening (Remastered 2022, Extended Version)";
    for (const user of users) user.songs = user.songs.map((song) => ({ ...song, title, artist }));
    await route.fulfill({ response, json: users });
  });
  const before = page.viewportSize();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/settings");
    const row = page.getByTestId("stored-song").first();
    await page.getByTestId("storage-user").filter({ has: row }).first().locator("summary").click();
    const [title, name] = [row.getByTestId("stored-title"), row.getByTestId("stored-artist")];
    await expect(name).toHaveText(artist);
    for (const text of [title, name])
      expect(await text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const [above, below] = [await title.boundingBox(), await name.boundingBox()];
    expect(below!.y).toBeGreaterThanOrEqual(above!.y + above!.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.unroute(/\/api\/storage$/);
  if (before) await page.setViewportSize(before);
}

test("the admin deletes audio, the song says so, and new audio brings it back", async ({
  page,
}) => {
  await signUp(page);
  await expect(page.getByTestId("library-empty")).toBeVisible();
  await makeAdmin(page);
  const title = `Stored ${Date.now()}`;
  await upload(page, `${title}.wav`);
  await scoreReady(page);
  const song = page.url();
  // Practised somewhere in it, on another day.
  const place = { positionMs: 9000, rate: 0.8, loop: { startBar: 1, endBar: 4 } };
  await page.evaluate(
    async ([url, body]) => {
      const headers = { "content-type": "application/json" };
      await fetch(url!, { method: "POST", headers, body: body! });
    },
    [`${song.replace("/songs/", "/api/songs/")}/practice`, JSON.stringify({ place, played: null })],
  );

  await longNamesFit(page);
  await page.goto("/settings");
  await expect(page.getByTestId("storage-total")).toBeVisible();
  const stored = page.getByTestId("stored-song").filter({ hasText: title });
  await page.getByTestId("storage-user").filter({ has: stored }).locator("summary").click();
  await stored.getByTestId("remove-audio").click();
  await page.getByTestId("confirm-remove-audio").click();
  await expect(stored).toHaveCount(0);

  await page.goto(song);
  await scoreReady(page);
  const notice = page.getByTestId("audio-notice");
  await expect(notice).toHaveAttribute("data-reason", "removed");
  await expect(page.getByTestId("play")).toBeDisabled();

  await notice.getByTestId("attach-audio").click();
  const dialog = page.getByTestId("attach-dialog");
  await dialog
    .getByTestId("attach-audio-input")
    .setInputFiles({ name: "again.wav", mimeType: "audio/wav", buffer: toneWav() });
  await expect(notice).toHaveCount(0);
  await expect(page.getByTestId("play")).toBeEnabled();
  await expect(page.getByTestId("resume-notice")).toContainText("at 80%");
  await expect(page.getByTestId("loop-to-value")).toHaveText("4");
});

test("somebody else sees neither the invites nor the storage", async ({ page, browser }) => {
  // The very first account is the admin, so this one has to come second.
  const context = await browser.newContext();
  const first = await context.newPage();
  await signUp(first);
  await expect(first.getByTestId("library-empty")).toBeVisible();
  await context.close();

  await signUp(page);
  await expect(page.getByTestId("library-empty")).toBeVisible();
  await expect(page.getByTestId("nav-invites")).toHaveCount(0);
  await page.goto("/invites");
  await expect(page).not.toHaveURL(/invites/);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("storage-total")).toHaveCount(0);
  expect((await page.request.get("/api/storage")).status()).toBe(403);
});
