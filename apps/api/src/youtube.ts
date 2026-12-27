import { VIDEO_ID, type YouTubeInfo } from "@fretsight/schema";
import { z } from "zod";
import { HttpError } from "./errors.ts";

const OEMBED_ENDPOINT = "https://www.youtube.com/oembed";
const OEMBED_TIMEOUT_MS = 5000;
const OEMBED_MAX_BYTES = 64 * 1024;
const OEmbedSchema = z.object({ title: z.string(), author_name: z.string() });

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const unavailable = (): HttpError =>
  new HttpError(
    422,
    "youtube_unavailable",
    "YouTube did not return this video. It may be private or removed. You can upload a file instead.",
  );

/** Title and channel from YouTube's oEmbed endpoint: one fixed host, no redirects, bounded in time and size. */
export async function fetchYouTubeInfo(fetcher: FetchLike, videoId: string): Promise<YouTubeInfo> {
  if (!VIDEO_ID.test(videoId)) throw unavailable();
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const query = new URLSearchParams({ url: watchUrl, format: "json" });
  try {
    const response = await fetcher(`${OEMBED_ENDPOINT}?${query}`, {
      redirect: "error",
      signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS),
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw unavailable();
    const info = OEmbedSchema.parse(JSON.parse(await readText(response, OEMBED_MAX_BYTES)));
    return {
      videoId,
      title: cleanText(info.title) || "Untitled video",
      channel: cleanText(info.author_name),
    };
  } catch {
    // Timeouts, redirects, oversized or odd replies all mean the same to the person who pasted the link.
    throw unavailable();
  }
}

/** One line of printable text, short enough for the song schema. */
export const cleanText = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ")
    .trim()
    .slice(0, 200)
    // The cut can go through the middle of an emoji.
    .replace(/[\uD800-\uDBFF]$/, "")
    .toWellFormed()
    .trim();

export const readText = async (response: Response, maxBytes: number): Promise<string> =>
  (await readBytes(response, maxBytes)).toString("utf8");

export async function readBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const body: AsyncIterable<Uint8Array> | null = response.body;
  if (!body) return Buffer.alloc(0);
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error("Response too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
