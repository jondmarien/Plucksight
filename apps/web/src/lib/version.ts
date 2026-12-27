import { version } from "../../package.json";

/** Of this copy of Plucksight. The worker writes the same number into every song it works out. */
export const VERSION = version;

/** Which version a tab is from, as the start of a sentence. Up to 0.1.3 it was not kept. */
export const madeWithText = (madeWith: string | null): string =>
  madeWith === null ? "Made with 0.1.3 or older" : `Made with ${madeWith}`;
