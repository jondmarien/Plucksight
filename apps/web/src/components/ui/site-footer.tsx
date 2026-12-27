import { Link } from "@tanstack/react-router";
import { DEMO, DEMO_SITE, REPOSITORY } from "../../lib/demo.ts";

const MAKER = [
  { name: "GitHub", url: "https://github.com/jondmarien" },
  { name: "LinkedIn", url: "https://www.linkedin.com/in/jondmarien" },
  { name: "Portfolio", url: "https://chron0.tech" },
];

/** On every page but a song, where the player needs all the room. */
export function SiteFooter() {
  return (
    <footer className="site-footer" data-testid="site-footer">
      {/* The demo leads to the app, and the app to the demo. */}
      {DEMO ? (
        <ul>
          <li>
            <a href={REPOSITORY}>Get Plucksight</a>
          </li>
          <li>
            <Link to="/" hash="privacy">
              Privacy
            </Link>
          </li>
        </ul>
      ) : (
        <a href={DEMO_SITE}>Demo</a>
      )}
      <nav aria-labelledby="made-by">
        <span id="made-by">Made by Jon Marien</span>
        <ul>
          {MAKER.map(({ name, url }) => (
            <li key={name}>
              <a href={url} rel="me">
                {name}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
