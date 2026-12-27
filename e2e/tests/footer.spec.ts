import { BASE_URL } from "../environment.ts";
import { expect, test } from "../helpers.ts";

const LINKS = {
  Demo: "https://www.plucksight.app/",
  GitHub: "https://github.com/jondmarien",
  LinkedIn: "https://www.linkedin.com/in/jondmarien",
  Portfolio: "https://chron0.tech",
};

test("the footer is on every page but a song", async ({ songPage: page, browser }) => {
  const footer = page.getByTestId("site-footer");
  await expect(footer).toHaveCount(0);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/", "/new", "/practice", "/tuner", "/settings"]) {
      await page.goto(path);
      for (const [name, url] of Object.entries(LINKS))
        await expect(footer.getByRole("link", { name, exact: true })).toHaveAttribute("href", url);
      // At the bottom of the window or of the page, whichever is lower, and never wider than either.
      const { gap, wide } = await footer.evaluate((element) => ({
        gap:
          document.documentElement.scrollHeight - element.getBoundingClientRect().bottom - scrollY,
        wide: document.documentElement.scrollWidth - innerWidth,
      }));
      expect(Math.abs(gap)).toBeLessThanOrEqual(1);
      expect(wide).toBeLessThanOrEqual(0);
    }
  }
  const stranger = await browser.newPage({ baseURL: BASE_URL });
  await stranger.goto("/sign-in");
  await expect(stranger.getByTestId("site-footer")).toBeVisible();
  await stranger.close();
});
