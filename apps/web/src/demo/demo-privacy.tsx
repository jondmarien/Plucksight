import { Link } from "@tanstack/react-router";
import { useTitle } from "../lib/use-title.ts";

/** Says what `demo-analytics.ts` does. Change both together. */
export function DemoPrivacy() {
  useTitle("Privacy");
  return (
    <main
      id="privacy"
      className="mx-auto grid w-full max-w-2xl content-start gap-4 px-4 pt-6 pb-10 text-soft sm:px-6 sm:pt-10"
      data-testid="demo-privacy"
    >
      <h1 className="text-3xl text-ink">Privacy</h1>
      <p>
        There are no accounts, uploads or cookies here. What you change in the song and what the
        tuner hears stay in your browser.
      </p>
      <p>
        We count visits and measure how fast the pages are, with{" "}
        <a className="link" href="https://vercel.com/docs/analytics/privacy-policy">
          Web Analytics
        </a>{" "}
        and{" "}
        <a className="link" href="https://vercel.com/docs/speed-insights/privacy-policy">
          Speed Insights
        </a>{" "}
        from Vercel. We see which page was opened and when, which site led to it, the country,
        region and city, and the browser, system, device and speed of the connection. For a press
        that the page was slow to answer, we also see which button it was. We do not see your IP
        address, or who you are.
      </p>
      <p>
        Vercel hosts this site, so your IP address does reach it, as it reaches the host of any
        site. To count you once, it makes a code from your request that is thrown away after a day,
        so nobody is followed to the next day or to another site.
      </p>
      <p>
        If your browser sends Do Not Track or Global Privacy Control, you are not counted. Your own
        copy of Plucksight has none of this.
      </p>
      <Link to="/" className="link justify-self-start">
        Back to the demo
      </Link>
    </main>
  );
}
