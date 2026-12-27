import { possibleCredits } from "@fretsight/schema";
import type {
  AstraStatus,
  Promised,
  RearrangeRequest,
  SongDetail,
  SongName,
  UserChange,
  UserView,
} from "@fretsight/schema";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReadFile, readFileDetails, smallCover } from "../file-details.ts";
import { type Api, api } from "./client.ts";
import {
  astraQuery,
  practiceQuery,
  songKey,
  songsQuery,
  storageQuery,
  usersQuery,
} from "./queries.ts";
import type { UploadOptions } from "./upload.ts";

function remember(client: QueryClient, song: SongDetail): void {
  client.setQueryData(songKey(song.id), song);
  void client.invalidateQueries({ queryKey: songsQuery.queryKey, exact: true });
}

/** Nobody sees this: the dialog that would show it is gone. */
class RedoGivenUp extends Error {}

/** A song without its picture is still a song, so this never fails. */
export async function saveCover(
  id: string,
  { picture }: Pick<ReadFile, "picture">,
  jobId?: string,
): Promise<SongDetail | null> {
  const jpeg = picture && (await smallCover(picture));
  return jpeg ? api.saveCover(id, jpeg, jobId).catch(() => null) : null;
}

/**
 * Fills in what a new file for a song does not say. It goes along with the file, so that it only counts
 * once that has worked.
 */
export async function withLookUp(
  read: ReadFile,
  saved: Pick<SongDetail, "title" | "artist" | "cover">,
  rename: boolean,
  ask: Api["lookUpName"] = (name) => api.lookUpName(name),
): Promise<ReadFile> {
  const { details, durationMs } = read;
  const name: SongName = {
    title: (rename && details?.title) || saved.title,
    artist: (rename && details?.artist) || saved.artist,
  };
  if (possibleCredits(name).length === 0) return read;
  const { found } = await ask({ ...name, durationMs });
  if (!found) return read;
  return {
    ...read,
    details: {
      title: rename ? found.title : (details?.title ?? found.title),
      artist: rename ? found.artist : (details?.artist ?? found.artist),
      // An album and a year belong together.
      ...(details?.album
        ? { album: details.album, year: details.year }
        : { album: found.album, year: found.year }),
      isrc: details?.isrc ?? null,
    },
    // A cover that is there stays.
    picture:
      found.cover && !saved.cover
        ? new Blob([Uint8Array.from(atob(found.cover), (c) => c.charCodeAt(0))], {
            type: "image/jpeg",
          })
        : null,
  };
}

export function useAttachAudio(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      file,
      lookUp,
      artist,
      isClosed,
      ...options
    }: UploadOptions & {
      file: Blob;
      promise?: Promised;
      redo?: boolean;
      rename?: boolean;
      lookUp?: boolean;
      /** Who plays it, when the song does not say. Kept even if nothing is found. */
      artist?: string | null;
      isClosed?: () => boolean;
    }) => {
      let read = await readFileDetails(file);
      if (artist || (lookUp && !read.picture)) {
        let saved = client.getQueryData<SongDetail>(songKey(id)) ?? (await api.song(id));
        if (artist && !saved.artist) {
          const edit = { type: "setMeta", title: saved.title, artist } as const;
          saved = await api.patchSong(id, saved.revision, [edit]);
          remember(client, saved);
        }
        if (lookUp && !read.picture) read = await withLookUp(read, saved, options.rename ?? false);
      }
      if (isClosed?.()) throw new RedoGivenUp();
      options.onProgress?.(0);
      const song = await api.attachAudio(id, file, { ...options, details: read.details });
      return (await saveCover(id, read, song.job?.id)) ?? song;
    },
    onSuccess: (song) => remember(client, song),
  });
}

export function useRetrySong(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.retry(id),
    onSuccess: (song) => remember(client, song),
  });
}

interface RedoOptions {
  /** What the song is called from now on. */
  name?: SongName | null;
  /** Asks MusicBrainz for what is missing. */
  lookUp?: boolean;
  /** The tab stays when the dialog is gone after the lookup, whichever way it was closed. */
  isClosed?: () => boolean;
}

export function useRedoSong(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, lookUp, isClosed }: RedoOptions) => {
      const { revision } = client.getQueryData<SongDetail>(songKey(id)) ?? (await api.song(id));
      if (name) remember(client, await api.patchSong(id, revision, [{ type: "setMeta", ...name }]));
      // Before the work starts, so that a busy MusicBrainz can be tried again or left out.
      if (lookUp) await api.lookUp(id);
      if (isClosed?.()) throw new RedoGivenUp();
      return api.redo(id);
    },
    onSuccess: (song) => remember(client, song),
    // Something else happened to the song, or only its name has changed. The newest one shows what.
    onError: () => client.invalidateQueries({ queryKey: songKey(id) }),
  });
}

export function useRearrange(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: RearrangeRequest & { revision: number }) => api.rearrange(id, request),
    onSuccess: (song) => remember(client, song),
    // A conflict means our copy is old. Fetch the new one so that the next try can work.
    onError: () => client.invalidateQueries({ queryKey: songKey(id) }),
  });
}

export function useDeleteSong(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.remove(id),
    onSuccess: async () => {
      client.removeQueries({ queryKey: songKey(id) });
      await client.invalidateQueries({ queryKey: songsQuery.queryKey, exact: true });
    },
  });
}

/** For every change to the saved loops of a song. */
export function useLoopChange<T, R>(songId: string, change: (input: T) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: () => client.invalidateQueries({ queryKey: practiceQuery(songId).queryKey }),
  });
}

/** For every change to the Astra settings. The server answers each one with the new status. */
export function useAstraChange<T = void>(change: (input: T) => Promise<AstraStatus>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (status) => client.setQueryData(astraQuery.queryKey, status),
    // A key that was refused may still have changed what the server thinks of the old one.
    onError: () => client.invalidateQueries({ queryKey: astraQuery.queryKey }),
  });
}

export function useChangeUser(userId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: UserChange) => api.changeUser(userId, change),
    onSuccess: (user: UserView) =>
      client.setQueryData(usersQuery.queryKey, (users) =>
        users?.map((u) => (u.id === user.id ? user : u)),
      ),
  });
}

export function useRemoveAudio(songId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.removeAudio(songId),
    onSuccess: async () => {
      // It may be a song of the admin.
      void client.invalidateQueries({ queryKey: songKey(songId) });
      await client.invalidateQueries({ queryKey: storageQuery.queryKey });
    },
  });
}
