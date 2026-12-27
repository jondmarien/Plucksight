export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const WATCH_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "www.youtube-nocookie.com",
]);
const ID_IN_PATH = /^\/(?:shorts|embed|live|v)\/([^/]+)\/?$/;

/**
 * Reads the 11-character video id out of a pasted link, or returns null. The link itself is never
 * fetched or stored; every later URL is rebuilt from the id.
 */
export function extractVideoId(input: string): string | null {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;

  let id: string | null | undefined;
  if (url.hostname === "youtu.be") id = url.pathname.replace(/^\/|\/$/g, "");
  else if (!WATCH_HOSTS.has(url.hostname)) return null;
  else if (url.pathname === "/watch") id = url.searchParams.get("v");
  else id = ID_IN_PATH.exec(url.pathname)?.[1];
  return id && VIDEO_ID.test(id) ? id : null;
}
