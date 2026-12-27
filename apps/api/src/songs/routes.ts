import {
  CreateYouTubeSongSchema,
  extractVideoId,
  type FileDetails,
  FileDetailsSchema,
  LyricsSchema,
  LookedUpSchema,
  LookUpSchema,
  PatchSongSchema,
  RearrangeSongSchema,
  SongDetailSchema,
  SongSummarySchema,
  YouTubeInfoSchema,
} from "@fretsight/schema";
import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { Config } from "../config.ts";
import { HttpError, notFound } from "../errors.ts";
import type { Logger } from "../log.ts";
import { fetchLyrics } from "../lyrics.ts";
import { DEFAULT_TIMEOUTS, type MediaStore } from "../media/store.ts";
import {
  type AppEnv,
  createRouter,
  declaredLength,
  errors,
  IdParam,
  json,
  jsonBody,
  limitBody,
  noContent,
} from "../router.ts";
import type { RateLimiter } from "../security.ts";
import { isJpeg, type SongLookup } from "../song-lookup.ts";
import { cleanText, type FetchLike, fetchYouTubeInfo } from "../youtube.ts";
import { requirePromise } from "./promises.ts";
import type { SongService } from "./service.ts";

const JSON_LIMIT = 64 * 1024;
/** `replaceBars` carries whole bars: 64 of them full of sixteenth-note chords are about 1 MB. */
const EDITS_LIMIT = 4 * 1024 * 1024;

/** `UPLOAD_PROMISE.version`. Without it a public server answers `promise_needed`. */
const PromiseQuery = z.object({ promise: z.string().optional() });
/** `FileDetails` as JSON. What a file says about itself is never worth refusing the file for. */
const DetailsQuery = z.object({
  details: z
    .string()
    .max(8000)
    .optional()
    .transform((text): FileDetails | null => {
      try {
        const { title, artist, album, ...rest } = FileDetailsSchema.parse(JSON.parse(text ?? ""));
        const clean = (tag: string | null) => (tag && cleanText(tag)) || null;
        return { title: clean(title), artist: clean(artist), album: clean(album), ...rest };
      } catch {
        return null;
      }
    }),
});
/** The browser makes the picture small first: 320 pixels wide is about 30 KB. */
const COVER_LIMIT = 256 * 1024;
const UploadQuery = z.object({
  title: z.string().max(1000).default("").transform(cleanText),
  source: z.enum(["upload", "recording"]).default("upload"),
  ...PromiseQuery.shape,
  ...DetailsQuery.shape,
});
/** With `redo` the tab is worked out again too, and not only the tracks. */
const AudioQuery = PromiseQuery.extend({
  redo: z.literal("true").optional(),
  /** With `redo`: the song takes its title and artist from the file, once that has worked. */
  rename: z.literal("true").optional(),
  ...DetailsQuery.shape,
});
const DEFAULT_TITLE = { upload: "Untitled song", recording: "Untitled recording" };

const songResponse = json(SongDetailSchema, "The song.");
const rawBody = {
  required: true,
  description: "The file itself, not a form.",
  content: { "application/octet-stream": { schema: z.string().meta({ format: "binary" }) } },
};

const listRoute = createRoute({
  method: "get",
  path: "/",
  responses: { 200: json(z.array(SongSummarySchema), "Your songs, newest first."), ...errors },
});
const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  request: { params: IdParam },
  responses: { 200: songResponse, ...errors },
});
const lyricsRoute = createRoute({
  method: "get",
  path: "/{id}/lyrics",
  request: { params: IdParam },
  responses: { 200: json(LyricsSchema, "The words, looked up at LRCLIB."), ...errors },
});
const youtubeRoute = createRoute({
  method: "post",
  path: "/youtube",
  middleware: limitBody(JSON_LIMIT),
  request: { body: jsonBody(CreateYouTubeSongSchema) },
  responses: { 201: songResponse, ...errors },
});
const videoRoute = createRoute({
  method: "post",
  path: "/youtube/info",
  middleware: limitBody(JSON_LIMIT),
  request: { body: jsonBody(CreateYouTubeSongSchema.pick({ url: true })) },
  responses: { 200: json(YouTubeInfoSchema, "What YouTube says about a video."), ...errors },
});
const coverRoute = createRoute({
  method: "put",
  path: "/{id}/cover",
  middleware: limitBody(COVER_LIMIT),
  request: { params: IdParam, query: z.object({ job: z.string().max(64).optional() }) },
  responses: { 200: songResponse, ...errors },
});
const uploadRoute = createRoute({
  method: "post",
  path: "/upload",
  request: { query: UploadQuery, body: rawBody },
  responses: { 201: songResponse, ...errors },
});
const audioRoute = createRoute({
  method: "put",
  path: "/{id}/audio",
  request: { params: IdParam, query: AudioQuery, body: rawBody },
  responses: { 200: songResponse, ...errors },
});
const patchRoute = createRoute({
  method: "patch",
  path: "/{id}",
  middleware: limitBody(EDITS_LIMIT),
  request: { params: IdParam, body: jsonBody(PatchSongSchema) },
  responses: { 200: songResponse, ...errors },
});
const rearrangeRoute = createRoute({
  method: "post",
  path: "/{id}/rearrange",
  middleware: limitBody(JSON_LIMIT),
  request: { params: IdParam, body: jsonBody(RearrangeSongSchema) },
  responses: { 202: songResponse, ...errors },
});
const retryRoute = createRoute({
  method: "post",
  path: "/{id}/retry",
  request: { params: IdParam },
  responses: { 200: songResponse, ...errors },
});
const lookUpRoute = createRoute({
  method: "post",
  path: "/{id}/look-up",
  request: { params: IdParam },
  responses: { 200: songResponse, ...errors },
});
/** For a file that is about to be sent for a song. Nothing is saved: it goes along with the file. */
const lookUpNameRoute = createRoute({
  method: "post",
  path: "/look-up",
  middleware: limitBody(JSON_LIMIT),
  request: { body: jsonBody(LookUpSchema) },
  responses: { 200: json(LookedUpSchema, "What was found, if anything."), ...errors },
});
const redoRoute = createRoute({
  method: "post",
  path: "/{id}/redo",
  request: { params: IdParam },
  responses: { 202: songResponse, ...errors },
});
const deleteRoute = createRoute({
  method: "delete",
  path: "/{id}",
  request: { params: IdParam },
  responses: noContent,
});
interface SongRoutesDeps {
  songs: SongService;
  store: MediaStore;
  config: Pick<Config, "maxUploadBytes" | "lyricsEnabled" | "publicServer">;
  fetcher: FetchLike;
  youtubeLimiter: RateLimiter;
  lyricsLimiter: RateLimiter;
  lookup: SongLookup;
  lookupLimiter: RateLimiter;
  log: Logger;
  uploadTimeouts?: typeof DEFAULT_TIMEOUTS;
}

/** Expects the signed-in user in `c.var.user`. */
export function songRoutes(deps: SongRoutesDeps) {
  const {
    songs,
    store,
    config,
    fetcher,
    youtubeLimiter,
    lyricsLimiter,
    lookup,
    lookupLimiter,
    log,
  } = deps;
  const uploads = new Map<string, number>();

  /** Stores the request body. `accept` gets the number of files this user is already sending. */
  async function receiveFile(
    c: Context<AppEnv>,
    accept: (uploading: number) => void,
  ): Promise<string> {
    const userId = c.var.user.id;
    const uploading = uploads.get(userId) ?? 0;
    accept(uploading);
    uploads.set(userId, uploading + 1);
    try {
      return await store.write(c.req.raw.body, "src", {
        maxBytes: config.maxUploadBytes,
        declaredBytes: declaredLength(c),
        ...(deps.uploadTimeouts ?? DEFAULT_TIMEOUTS),
      });
    } finally {
      const left = (uploads.get(userId) ?? 1) - 1;
      if (left > 0) uploads.set(userId, left);
      else uploads.delete(userId);
    }
  }

  async function lookUp(c: Context<AppEnv>, url: string) {
    const videoId = extractVideoId(url);
    if (!videoId)
      throw new HttpError(400, "invalid_request", "That is not a link to a YouTube video.");
    youtubeLimiter.take(c.var.user.id);
    return fetchYouTubeInfo(fetcher, videoId);
  }

  /** Somebody's own server does not ask, so there is nothing to keep either. */
  const promiseFrom = (given: unknown) => (config.publicServer ? requirePromise(given) : null);

  return createRouter()
    .openapi(listRoute, (c) => c.json(songs.list(c.var.user.id), 200))
    .openapi(getRoute, (c) => c.json(songs.get(c.var.user.id, c.req.valid("param").id), 200))
    .openapi(lyricsRoute, async (c) => {
      if (!config.lyricsEnabled) throw notFound();
      const song = songs.get(c.var.user.id, c.req.valid("param").id);
      lyricsLimiter.take(c.var.user.id);
      return c.json(await fetchLyrics(fetcher, song, log), 200);
    })
    .openapi(youtubeRoute, async (c) => {
      const { url, promise } = c.req.valid("json");
      const promised = promiseFrom(promise);
      const info = await lookUp(c, url);
      return c.json(songs.createFromYouTube(c.var.user.id, info, promised), 201);
    })
    .openapi(videoRoute, async (c) => c.json(await lookUp(c, c.req.valid("json").url), 200))
    .openapi(coverRoute, async (c) => {
      const jpeg = Buffer.from(await c.req.arrayBuffer());
      if (!isJpeg(jpeg))
        throw new HttpError(400, "invalid_request", "The picture has to be a JPEG.");
      const { id } = c.req.valid("param");
      return c.json(songs.saveCover(c.var.user.id, id, jpeg, c.req.valid("query").job), 200);
    })
    .openapi(uploadRoute, async (c) => {
      const { title, source, promise, details } = c.req.valid("query");
      const promised = promiseFrom(Number(promise));
      const userId = c.var.user.id;
      const file = await receiveFile(c, (uploading) => songs.assertCanUpload(userId, uploading));
      const input = { title: title || DEFAULT_TITLE[source], source, details };
      return c.json(await songs.createFromFile(userId, file, promised, input), 201);
    })
    .openapi(audioRoute, async (c) => {
      const { id } = c.req.valid("param");
      const { promise, redo, rename, details } = c.req.valid("query");
      const promised = promiseFrom(Number(promise));
      const options = { redo: redo === "true", renames: rename === "true", details };
      const userId = c.var.user.id;
      const file = await receiveFile(c, (uploading) =>
        songs.assertCanAttachAudio(userId, id, uploading, options),
      );
      return c.json(await songs.attachAudio(userId, id, file, promised, options), 200);
    })
    .openapi(patchRoute, (c) => {
      const { revision, edits } = c.req.valid("json");
      return c.json(songs.edit(c.var.user.id, c.req.valid("param").id, revision, edits), 200);
    })
    .openapi(rearrangeRoute, (c) => {
      const { revision, ...request } = c.req.valid("json");
      const { id } = c.req.valid("param");
      return c.json(songs.rearrange(c.var.user.id, id, revision, request), 202);
    })
    .openapi(retryRoute, (c) => c.json(songs.retry(c.var.user.id, c.req.valid("param").id), 200))
    .openapi(lookUpRoute, async (c) => {
      // Covers belong to somebody, and a server for strangers has nobody's leave to show them.
      if (config.publicServer) throw notFound();
      const { id } = c.req.valid("param");
      const userId = c.var.user.id;
      const song = songs.get(userId, id);
      lookupLimiter.take(userId);
      const found = await lookup.find(song);
      return c.json(found ? songs.saveFound(userId, id, song.revision, found) : song, 200);
    })
    .openapi(lookUpNameRoute, async (c) => {
      if (config.publicServer) throw notFound();
      lookupLimiter.take(c.var.user.id);
      const found = await lookup.find(c.req.valid("json"));
      return c.json({ found: found && { ...found, cover: found.cover?.toBase64() ?? null } }, 200);
    })
    .openapi(redoRoute, (c) => c.json(songs.redo(c.var.user.id, c.req.valid("param").id), 202))
    .openapi(deleteRoute, async (c) => {
      await songs.delete(c.var.user.id, c.req.valid("param").id);
      return c.body(null, 204);
    });
}
