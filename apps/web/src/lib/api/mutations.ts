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
import { api } from "./client.ts";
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

/** A song without its picture is still a song, so this never fails. */
export async function saveCover(
  id: string,
  { picture }: Pick<ReadFile, "picture">,
  jobId?: string,
): Promise<SongDetail | null> {
  const jpeg = picture && (await smallCover(picture));
  return jpeg ? api.saveCover(id, jpeg, jobId).catch(() => null) : null;
}

export function useAttachAudio(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      file,
      lookUp,
      ...options
    }: UploadOptions & {
      file: Blob;
      promise?: Promised;
      redo?: boolean;
      rename?: boolean;
      lookUp?: boolean;
    }) => {
      const read = await readFileDetails(file);
      if (lookUp && !read.picture) await api.lookUp(id);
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
}

export function useRedoSong(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, lookUp }: RedoOptions) => {
      const { revision } = client.getQueryData<SongDetail>(songKey(id)) ?? (await api.song(id));
      if (name) remember(client, await api.patchSong(id, revision, [{ type: "setMeta", ...name }]));
      // Before the work starts, so that a busy MusicBrainz can be tried again or left out.
      if (lookUp) await api.lookUp(id);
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
