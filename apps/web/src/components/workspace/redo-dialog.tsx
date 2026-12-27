import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useRedoSong } from "../../lib/api/mutations.ts";
import { astraQuery, configQuery } from "../../lib/api/queries.ts";
import { failureMessage } from "../../lib/messages.ts";
import { madeWithText, VERSION } from "../../lib/version.ts";
import { AttachAudio } from "../library/attach-audio.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Problem } from "../ui/screens.tsx";
import { useWorkspace } from "./context.ts";

/** Throws the tab away and makes a new one from the same recording, once somebody confirms it. */
export function RedoDialog({ onClose }: { onClose: () => void }) {
  const { detail, queue } = useWorkspace();
  const { data: config } = useQuery(configQuery);
  const { data: astra } = useQuery(astraQuery);
  const redo = useRedoSong(detail.id);
  const [unsaved, setUnsaved] = useState(false);
  const canFetch = detail.youtube !== null && config?.ytdlpEnabled === true;
  const hasAudio = detail.tracks.some(({ kind }) => kind === "original") || canFetch;
  const problem = unsaved
    ? "Your last edits are still being saved. Try again in a moment."
    : redo.error
      ? failureMessage(redo.error)
      : null;

  return (
    <Dialog title="Work this song out again?" onClose={onClose} testId="redo-dialog">
      <div className="grid gap-4">
        <p>
          Plucksight listens to the recording from the start and writes a new tab. That takes a few
          minutes, and the song cannot be played meanwhile.
        </p>
        <p data-testid="redo-version">
          {detail.madeWith === VERSION
            ? `This tab was already made with ${VERSION}, the version you have. A new one will be much the same.`
            : `${madeWithText(detail.madeWith)}. You have ${VERSION} now.`}
        </p>
        <dl className="grid gap-2">
          <div>
            <dt className="font-semibold">What you lose</dt>
            <dd>
              Everything you changed in the tab: notes, chords, sections, key, tuning and capo. This
              cannot be undone.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">What stays</dt>
            <dd>
              Title, artist, the recording and your practice time. Saved loops stay at the same bar
              numbers, and one that ends after the new tab does is hidden.
            </dd>
          </div>
        </dl>
        {astra?.source === "own" ? (
          <p data-testid="redo-cost">
            Plucky checks the new tab, and OpenAI charges your key for that like for a new song.
          </p>
        ) : astra?.source === "endpoint" && astra.endpoint?.checkSongs ? (
          <p data-testid="redo-cost">
            Your own AI checks the new tab. If it is a paid service, that costs as much as for a new
            song.
          </p>
        ) : null}
        {hasAudio ? null : (
          <p>
            <strong>The recording is no longer stored here.</strong> Add the file again to start.
          </p>
        )}
        {problem ? <Problem>{problem}</Problem> : null}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="btn" onClick={onClose}>
            Keep this tab
          </button>
          {hasAudio ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={redo.isPending}
              onClick={() => {
                setUnsaved(queue.hasUnsaved);
                if (!queue.hasUnsaved) redo.mutate();
              }}
              data-testid="confirm-redo"
            >
              Work it out again
            </button>
          ) : (
            <AttachAudio songId={detail.id} redo>
              Add the file
            </AttachAudio>
          )}
        </div>
      </div>
    </Dialog>
  );
}
