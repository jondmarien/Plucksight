import { expect, test } from "../helpers.ts";

interface Detail {
  analysis: { arrangements: { id: string; name: string }[] };
}

test("a tab that was made for the guitar says so", async ({ songPage: page }) => {
  await expect(page.getByTestId("arrangement-original")).toHaveText("Original");
  await page.getByTestId("open-about").click();
  await expect(page.getByTestId("made-for-guitar")).toHaveCount(0);

  await page.route(/\/api\/songs\/[^/]+$/, async (route) => {
    const response = await route.fetch();
    const detail = (await response.json()) as Detail;
    const original = detail.analysis.arrangements.find(({ id }) => id === "original");
    if (original) original.name = "Arranged for guitar";
    await route.fulfill({ response, json: detail });
  });
  await page.reload();
  await expect(page.getByTestId("arrangement-original")).toHaveText("Arranged for guitar");
  await page.getByTestId("open-about").click();
  await expect(page.getByTestId("made-for-guitar")).toContainText("hardly any guitar");
});
