import { inject } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";

/** The one place that is counted. Not a build on somebody's computer, a preview, or a copy elsewhere. */
const COUNTED = /^(www\.)?plucksight\.app$/;

/** Somebody who asks not to be followed is not counted, although this follows nobody. */
const asksNotTo = (): boolean => {
  const browser = navigator as Navigator & { globalPrivacyControl?: boolean };
  return browser.globalPrivacyControl === true || browser.doNotTrack === "1";
};

/** What comes after ? or # says nothing we want to know, and could say something about a person. */
function pageOnly<T extends { url: string }>(event: T): T {
  const { origin, pathname } = new URL(event.url);
  return { ...event, url: origin + pathname };
}

/**
 * Counts visits and measures loading times with Vercel, for the demo only. What visitors are told about
 * it is in `demo-privacy.tsx`, so change both together.
 */
export function countVisit(): void {
  if (!COUNTED.test(location.hostname) || asksNotTo()) return;
  inject({ mode: "production", beforeSend: pageOnly });
  injectSpeedInsights({ beforeSend: pageOnly });
}
