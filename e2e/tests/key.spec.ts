import { expect, saved, test } from "../helpers.ts";

test("a song can be written in another key, chosen by its name", async ({ songPage: page }) => {
  const facts = page.getByTestId("open-about");
  await expect(facts).toContainText("A major");
  await page.getByTestId("open-tuning").click();
  const key = page.getByTestId("play-in");
  await expect(key.locator("option:checked")).toHaveText("A major, as recorded");

  await key.selectOption("G major");
  await expect(page.getByTestId("transpose")).toContainText("−2");
  await expect(page.getByTestId("transpose-note")).toContainText("YouTube");
  await page.getByTestId("rearrange-apply").click();
  await expect(facts).toContainText("G major");

  // The recording is still in A, and the list says so.
  await page.getByTestId("open-tuning").click();
  await expect(key.locator("option:checked")).toHaveText("G major");
  await key.selectOption("A major, as recorded");
  await expect(page.getByTestId("transpose")).toContainText("None");
});

test("the recorded key can be chosen again from an octave away", async ({ songPage: page }) => {
  await page.getByTestId("open-tuning").click();
  const key = page.getByTestId("play-in");
  for (const [step, name] of [
    ["transpose-more", "A major, an octave up"],
    ["transpose-less", "A major, an octave down"],
  ] as const) {
    for (let i = 0; i < 12; i++) await page.getByTestId(step).click();
    await expect(key.locator("option:checked")).toHaveText(name);
    await key.selectOption("A major, as recorded");
    await expect(page.getByTestId("transpose")).toContainText("None");
  }
});

test("a key that was found wrong can be corrected, undone and kept", async ({ songPage: page }) => {
  const facts = page.getByTestId("open-about");
  const chords = await page.getByTestId("chord-chart").innerText();
  await facts.click();
  await page.getByTestId("details-key").selectOption("F# minor");
  await saved(page, () => page.getByTestId("details-save").click());
  await expect(facts).toContainText("F# minor");
  expect(await page.getByTestId("chord-chart").innerText()).toBe(chords);

  await page.getByTestId("toggle-edit").click();
  await saved(page, () => page.getByTestId("undo").click());
  await expect(facts).toContainText("A major");
  await saved(page, () => page.getByTestId("redo").click());

  await page.reload();
  await expect(facts).toContainText("F# minor");
  await page.getByTestId("open-tuning").click();
  await expect(page.getByTestId("play-in").locator("option:checked")).toHaveText(
    "F# minor, as recorded",
  );
});
