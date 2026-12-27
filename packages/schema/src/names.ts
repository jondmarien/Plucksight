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
const DASH = /\s+[-\u2013\u2014]\s+/g;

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
/** The channel of an artist has their name, or that with something behind it: `PorchSwingsVEVO`. */
const ownersOf = (channel: string): string[] =>
  [channel, channel.replace(/\s*(?:vevo|official|music|band|tv)\s*$/i, "")]
    .map(squeezed)
    .filter(Boolean);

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
  const name = withoutExtras(title);
  const dashes = [...name.matchAll(DASH)];
  const [first] = dashes;
  const last = dashes.at(-1);
  if (first && last) {
    const owners = ownersOf(channel);
    const front = {
      artist: name.slice(0, first.index),
      title: name.slice(first.index + first[0].length),
    };
    const back = {
      artist: name.slice(last.index + last[0].length),
      title: name.slice(0, last.index),
    };
    const [read, other] = [front, back].filter(({ artist }) => owners.includes(squeezed(artist)));
    if (read && (!other || first === last)) return read;
  }
  return { title, artist: null };
}

/** Between the names of several artists, or between them and the song. */
const LINKS = /\b(?:and|with|feat|ft|featuring|x|vs|by|the)\b/g;

/** Every artist by themselves, out of `A, B & C`. */
const artistsIn = (artist: string): string[] =>
  artist
    .split(/\s(?:feat|ft|featuring|with|and|x|vs)\b|[,;&/]/i)
    .map((name) => lettersOnly(name).replace(/^the (?=.)/, ""))
    .filter(Boolean);

/** Whole words only. Null when they are not there. */
function without(text: string, words: string): string | null {
  const at = ` ${text} `.indexOf(` ${words} `);
  return at < 0 ? null : `${text.slice(0, at)}${text.slice(at + words.length)}`.trim();
}

/**
 * What YouTube says is played in a video. It also names music in the background and the original of a
 * cover, so it only counts when the video is called after that song: its name, the artists, and nothing
 * else, like "part 2" or "cover by". `isSure` when the video or its channel names an artist too.
 */
export function songInVideo<Facts extends { title: string | null; artist: string | null }>(
  video: Pick<YouTubeInfo, "title" | "channel">,
  facts: Facts,
): { facts: Facts & SongName; isSure: boolean } | null {
  const { title, artist } = facts;
  if (!title || !artist) return null;
  const artists = artistsIn(artist);
  let rest = without(plainName(video.title), plainName(title));
  if (rest === null || artists.length === 0) return null;
  const isArtist = (name: string): boolean =>
    artists.some((one) => one.replaceAll(" ", "") === squeezed(name));
  const read = readVideoName(video).artist;
  let isSure = read === null ? ownersOf(video.channel).some(isArtist) : isArtist(read);
  if (read !== null && !isSure) return null;
  // The longest first: one name can be a part of another.
  for (const name of artists.toSorted((a, b) => b.length - a.length)) {
    const less = without(rest, name);
    if (less === null) continue;
    rest = less;
    isSure = true;
  }
  return rest.replace(LINKS, "").trim() ? null : { facts: { ...facts, title }, isSure };
}

export interface SongName {
  title: string;
  artist: string | null;
}

/** What a song is called by its file or its video. Null when they do not say, or say the same. */
export function knownName(
  song: SongName & {
    fileDetails: { title: string | null; artist: string | null } | null;
    youtube: Pick<YouTubeInfo, "title" | "channel"> | null;
  },
): SongName | null {
  const { fileDetails: file, youtube } = song;
  const video = youtube && readVideoName(youtube);
  const fromVideo = video?.artist ? video : null;
  const known =
    file?.title || file?.artist
      ? {
          title: file.title ?? fromVideo?.title ?? song.title,
          artist: file.artist ?? song.artist,
        }
      : fromVideo;
  return known && (known.title !== song.title || known.artist !== song.artist) ? known : null;
}

/**
 * Every way to read a name as a song and its artist, to look it up. Without an artist `A - B` can be
 * meant either way round, and a name without a dash is too little to go by.
 */
export function possibleCredits({ title, artist }: SongName): { title: string; artist: string }[] {
  if (artist) return [{ title: withoutExtras(title), artist }];
  const name = withoutExtras(title);
  const dashes = [...name.matchAll(DASH)];
  const [first] = dashes;
  const last = dashes.at(-1);
  if (!first || !last) return [];
  return [
    { artist: name.slice(0, first.index), title: name.slice(first.index + first[0].length) },
    { title: name.slice(0, last.index), artist: name.slice(last.index + last[0].length) },
  ].filter((credit) => plainName(credit.title) && plainArtist(credit.artist));
}

/** The same letters, whatever the capitals, accents and signs between them. */
export const sameLetters = (a: string, b: string): boolean => lettersOnly(a) === lettersOnly(b);
