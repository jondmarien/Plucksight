import { DEMO } from "../demo.ts";

const STORAGE_KEY = "fretsight-volume";
/** The last one that could be heard, to go back to after a mute. */
const AUDIBLE_KEY = "fretsight-volume-audible";

/**
 * Visitors of the demo did not come to be startled by a web page. Where the recording cannot be made
 * quieter, the clicks on top of it must not be either.
 */
const start = (): number => (DEMO && canSetVolume() ? 0.25 : 1);

const read = (key: string): number => {
  try {
    const saved = Number(localStorage.getItem(key) ?? start());
    return saved >= 0 && saved <= 1 ? saved : start();
  } catch {
    return start();
  }
};

export const savedVolume = (): number => read(STORAGE_KEY);
export const savedAudibleVolume = (): number => read(AUDIBLE_KEY) || start();

export function saveVolume(volume: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(volume));
    if (volume > 0) localStorage.setItem(AUDIBLE_KEY, String(volume));
  } catch {
    // Without storage the volume is only kept until the page closes.
  }
}

/** iPhones and iPads only let the buttons on the side change the volume of a recording. */
export function canSetVolume(): boolean {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
}
