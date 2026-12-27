import type { FileDetails } from "@fretsight/schema";

export interface ReadFile {
  details: FileDetails | null;
  durationMs: number | null;
  /** As it is in the file, which can be several megabytes. */
  picture: Blob | null;
}

const NOTHING: ReadFile = { details: null, durationMs: null, picture: null };
/** Only the tags are read, not the whole file, so this is for the odd one that needs more. */
const PATIENCE_MS = 4000;
const COVER_PIXELS = 320;
/** What programs write when they do not know. */
const PLACEHOLDER =
  /^(?:(?:audio ?)?(?:track|titel|piste|pista|spur) ?\d*|unknown(?: (?:artist|album|title))?|various(?: artists)?|untitled|<.*>)$/i;

function tag(value: string | undefined): string | null {
  const text = (value ?? "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim()
    .slice(0, 200)
    .toWellFormed()
    .trim();
  return PLACEHOLDER.test(text) ? null : text || null;
}

async function read(file: Blob): Promise<ReadFile> {
  // Large, and only needed by whoever adds a file.
  const { parseBlob } = await import("music-metadata");
  const { common, format } = await parseBlob(file);
  const isrc = common.isrcs?.[0]?.toUpperCase().replace(/[^A-Z0-9]/g, "") ?? "";
  const { year } = common;
  const details: FileDetails = {
    title: tag(common.title),
    artist: tag(common.artist),
    album: tag(common.album),
    year: year && Number.isInteger(year) && year >= 1000 && year <= 2999 ? year : null,
    isrc: /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc) ? isrc : null,
  };
  const pictures = common.picture ?? [];
  const picture = pictures.find(({ type }) => type === "Cover (front)") ?? pictures[0];
  return {
    details: Object.values(details).some((value) => value !== null) ? details : null,
    durationMs: format.duration ? Math.round(format.duration * 1000) : null,
    picture: picture ? new Blob([new Uint8Array(picture.data)], { type: picture.format }) : null,
  };
}

/** What a recording says about itself. Never fails: a file without all this is just as welcome. */
export function readFileDetails(file: Blob): Promise<ReadFile> {
  const late = new Promise<ReadFile>((resolve) => setTimeout(resolve, PATIENCE_MS, NOTHING));
  return Promise.race([read(file).catch(() => NOTHING), late]);
}

/** Drawn again, so that it is small and nothing but a picture gets to the server. */
export async function smallCover(picture: Blob): Promise<Blob | null> {
  try {
    const image = await createImageBitmap(picture);
    const scale = Math.min(1, COVER_PIXELS / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  } catch {
    return null;
  }
}
