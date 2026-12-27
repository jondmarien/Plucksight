import type { YouTubeInfo } from "./api.ts";

/** Words that people add to the name of a song, and that say nothing about which song it is. */
const NOISE =
  "official|lyrics?|music|video|audio|visuali[sz]er|hd|hq|4k|(?:\\d{4} )?remaster(?:ed)?(?: \\d{4})?";
const ONLY_NOISE = new RegExp(`^(?:(?:${NOISE})\\b\\s*)+$`, "i");
const IN_BRACKETS = /[([{]([^()[\]{}]*)[)\]}]/g;
const GUESTS = /^(?:feat|ft|featuring)\b/i;
/** Without brackets or a dash, "music" and "video" can be a part of the name. These cannot. */
const AT_THE_END =
  /(?<=\S)\s+(?:official(?: music| lyrics?)?(?: video| audio| visuali[sz]er)|(?:music|lyrics?) video|hd|hq|4k|(?:feat|ft)\.? .+|featuring .+)$/i;
const TRACK_NUMBER = /^\s*(?:\d{1,3}\s*[-._)]|0\d\s)\s*/;
const DASH = /\s+[-\u2013\u2014]\s+/;

/** `My Song (Official Video) [HD]` without what is not its name. The name itself stays as it is. */
export function withoutExtras(name: string): string {
  let short = name
    .replace(IN_BRACKETS, (group, inside: string) => {
      const text = inside.trim();
      return ONLY_NOISE.test(text) || GUESTS.test(text) ? " " : group;
    })
    .replace(/\s+/g, " ")
    .trim();
  for (let before = ""; before !== short;) {
    before = short;
    const cut = Math.max(short.lastIndexOf(" - "), short.lastIndexOf("|"));
    if (cut > 0 && ONLY_NOISE.test(short.slice(cut).replace(/^[\s|-]+/, "")))
      short = short.slice(0, cut).trim();
    short = short.replace(AT_THE_END, "");
  }
  return short || name.trim();
}

const lettersOnly = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The same for `01 - My Song (Official Video)` and `my song`. Live and acoustic versions stay apart. */
export const plainName = (name: string): string =>
  lettersOnly(withoutExtras(name.replace(TRACK_NUMBER, "").replaceAll("_", " ")));

/** The first artist only, because `A feat. B`, `A & B` and `A` are written for the same recording. */
export function plainArtist(artist: string): string {
  const [first = ""] = artist.split(/\s(?:feat|ft|featuring|with|and|x|vs)\b|[,;&/]/i);
  return (lettersOnly(first) || lettersOnly(artist)).replace(/^the (?=.)/, "");
}

/** YouTube makes these channels itself, one for each artist, and one for all compilations. */
const TOPIC = /^(?!Various Artists )(.+) - Topic$/;
const squeezed = (name: string): string => plainArtist(name).replaceAll(" ", "");
const channelName = (channel: string): string =>
  squeezed(channel.replace(/\s*(?:vevo|official|music|band|tv)\s*$/i, ""));

/**
 * Song and artist, out of the name of a video. `A - B` can be meant either way round, and any channel
 * can have it, so it is only taken apart when the channel is one of the two.
 */
export function readVideoName({ title, channel }: Pick<YouTubeInfo, "title" | "channel">): {
  title: string;
  artist: string | null;
} {
  const topic = TOPIC.exec(channel)?.[1];
  if (topic) return { title, artist: topic };
  const [left, ...rest] = title.split(DASH);
  const right = rest.join(" - ");
  const owner = channelName(channel);
  if (left && right && owner) {
    if (squeezed(left) === owner) return { title: withoutExtras(right), artist: left.trim() };
    const last = withoutExtras(right);
    if (squeezed(last) === owner) return { title: withoutExtras(left), artist: last };
  }
  return { title, artist: null };
}
