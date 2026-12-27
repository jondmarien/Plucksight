import { knownName, possibleCredits } from "@fretsight/schema";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { useRedoSong } from "../../lib/api/mutations.ts";
import { astraQuery, configQuery } from "../../lib/api/queries.ts";
import { failureMessage } from "../../lib/messages.ts";
import { madeWithText, VERSION } from "../../lib/version.ts";
import { AttachAudio, LOOKING_UP } from "../library/attach-audio.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { Problem } from "../ui/screens.tsx";
import { useWorkspace } from "./context.ts";

/** Throws the tab away and makes a new one from the same recording, once somebody confirms it. */
export function RedoDialog({ onClose }: { onClose: () => void }) {
  const { detail, queue } = useWorkspace();
  const { data: config } = useQuery(configQuery);
  const { data: astra } = useQuery(astraQuery);
  const redo = useRedoSong(detail.id);
  const [unsaved, setUnsaved] = useState(false);
  const [takesName, setTakesName] = useState(true);
  const [looksUp, setLooksUp] = useState(true);
  const [player, setPlayer] = useState("");
  /** Looking up can take a minute. Whoever closes the dialog meanwhile keeps the tab. */
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const isClosed = useCallback(() => closed.current, []);
  const canFetch = detail.youtube !== null && config?.ytdlpEnabled === true;
  const hasAudio = detail.tracks.some(({ kind }) => kind === "original") || canFetch;

  const known = hasAudio ? knownName(detail) : null;
  const called = (takesName && known) || { title: detail.title, artist: detail.artist };
  // A public server has no covers.
  const lacksDetails =
    config?.publicServer === false && (detail.cover === null || called.artist === null);
  // Without an artist there is too little to go by.
  const asksArtist = lacksDetails && possibleCredits(called).length === 0;
  const artist = (asksArtist && player.trim()) || null;
  const name = artist ? { ...called, artist } : takesName ? known : null;
  // A file that is still to come may say who plays.
  const canLookUp = lacksDetails && (!hasAudio || !asksArtist || artist !== null);
  const lookUp = canLookUp && looksUp;
  const checksNew =
    astra?.source === "own"
      ? astra.problem === null && (astra.capUsd === null || astra.spentUsd < astra.capUsd)
      : astra?.source === "endpoint" && astra.endpoint?.checkSongs === true;
  const losesCheck = detail.astra?.outcome === "used" && astra !== undefined && !checksNew;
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
            ? `This tab was already made with ${VERSION}, the version you have.${losesCheck ? "" : " A new one will be much the same."}`
            : `${madeWithText(detail.madeWith)}. You have ${VERSION} now.`}
        </p>
        <dl className="grid gap-2">
          <div>
            <dt className="font-semibold">What you lose</dt>
            <dd>
              Everything you changed in the tab: notes, chords, sections, key, tuning and capo. This
              cannot be undone.
            </dd>
            {losesCheck ? (
              <dd className="mt-2" data-testid="redo-loses-check">
                <strong>And what Plucky did for this tab:</strong> it corrected chords and notes,
                and gave the parts names like Verse and Chorus. It has no AI that checks new tabs
                now, so the new parts will be called Part A and Part B. To keep such names,{" "}
                <Link to="/settings" className="link">
                  set one up in Settings
                </Link>{" "}
                first.
              </dd>
            ) : null}
          </div>
          <div>
            <dt className="font-semibold">What stays</dt>
            <dd>
              The recording and your practice time. Saved loops stay at the same bar numbers, and
              one that ends after the new tab does is hidden.
            </dd>
          </div>
        </dl>
        {known ? (
          <Choice
            label={
              <>
                Call it <strong>{known.title}</strong>
                {known.artist ? ` by ${known.artist}` : ""}
              </>
            }
            note={`${detail.fileDetails?.title || detail.fileDetails?.artist ? "That came with the recording, or was looked up." : "That is what the video says."} Otherwise the title and artist stay as they are.`}
            checked={takesName}
            onChange={setTakesName}
            testId="redo-name"
          />
        ) : hasAudio ? null : (
          <Choice
            label="Take the title and artist from the file"
            note="If the file has them, and once the new tab is there."
            checked={takesName}
            onChange={setTakesName}
            testId="redo-name"
          />
        )}
        {asksArtist ? (
          <Field
            label="Who plays it?"
            hint={`${hasAudio ? "" : "If the file does not say. "}With the artist, the cover and album can be looked up.`}
            value={player}
            maxLength={200}
            onChange={(event) => setPlayer(event.target.value)}
            data-testid="redo-artist"
          />
        ) : null}
        {canLookUp ? (
          <Choice
            label={detail.cover ? "Look up the artist and album" : "Look up the cover and album"}
            note="Asks MusicBrainz and the Cover Art Archive, which get the title and the artist. It also corrects how these are written."
            checked={looksUp}
            onChange={setLooksUp}
            testId="redo-look-up"
          />
        ) : null}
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
        {redo.isPending && lookUp ? <p role="status">{LOOKING_UP}</p> : null}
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
                if (!queue.hasUnsaved) redo.mutate({ name, lookUp, isClosed });
              }}
              data-testid="confirm-redo"
            >
              {redo.isPending && lookUp ? "Looking it up…" : "Work it out again"}
            </button>
          ) : (
            <AttachAudio
              songId={detail.id}
              redo
              rename={takesName}
              lookUp={lookUp}
              artist={artist}
              isClosed={isClosed}
            >
              Add the file
            </AttachAudio>
          )}
        </div>
      </div>
    </Dialog>
  );
}

interface ChoiceProps {
  label: ReactNode;
  note: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testId: string;
}

function Choice({ label, note, checked, onChange, testId }: ChoiceProps) {
  const id = useId();
  return (
    <div className="promise">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-describedby={`${id}-note`}
        onChange={(event) => onChange(event.target.checked)}
        data-testid={testId}
      />
      <label htmlFor={id}>{label}</label>
      <p id={`${id}-note`} className="text-sm text-soft">
        {note}
      </p>
    </div>
  );
}
