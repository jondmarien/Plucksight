import { useEffect, useRef } from "react";

/** Says what `demo-analytics.ts` does. Change both together. */
export function DemoPrivacy() {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    // This page is loaded after the router has looked for what the link points to.
    if (location.hash === "#privacy") section.current?.scrollIntoView();
  }, []);
  return (
    <section ref={section} id="privacy" className="demo-privacy" data-testid="demo-privacy">
      <h2>Privacy</h2>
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
    </section>
  );
}
