import type { Edit } from "@fretsight/schema";
import { DEMO } from "../../lib/demo.ts";
import { formText } from "../../lib/forms.ts";
import { keyAt, keyFrom, keyName, keysOf } from "../../lib/keys.ts";
import { isMadeForGuitar } from "../../lib/original.ts";
import { madeWithText } from "../../lib/version.ts";
import { AstraReport } from "./astra-report.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { useWorkspace } from "./context.ts";

interface DetailsDialogProps {
  onClose: () => void;
  /** Asks whether to work out the whole song again. */
  onRedo: () => void;
}

/** What there is to know about the song, and the names that can be changed. */
export function DetailsDialog({ onClose, onRedo }: DetailsDialogProps) {
  const { song, queue, detail } = useWorkspace();
  // In the spelling of the list, whatever the song itself has.
  const known = keyAt(song, song.transpose);

  const save = (form: FormData): void => {
    const edits: Edit[] = [];
    const title = formText(form, "title");
    const artist = formText(form, "artist") || null;
    if (title && (title !== song.title || artist !== song.artist))
      edits.push({ type: "setMeta", title, artist });
    const key = keyFrom(formText(form, "key"));
    if (key && (!known || keyName(key) !== keyName(known)))
      edits.push({ type: "setKey", key: { ...key, confidence: 1 } });
    for (const section of song.sections) {
      const name = formText(form, section.id);
      if (name && name !== section.name)
        edits.push({ type: "renameSection", sectionId: section.id, name });
    }
    if (edits.length === 0 || queue.submit(edits)) onClose();
  };

  return (
    <Dialog title="About this song" onClose={onClose} testId="details-dialog">
      {isMadeForGuitar(song) ? (
        <p className="mb-4" data-testid="made-for-guitar">
          <strong>This tab was made for the guitar.</strong> We heard hardly any guitar in the
          recording. So the tab has what the other instruments or the singer play, with the bass of
          the chords. It is not what somebody played.
        </p>
      ) : null}
      {detail.cover || detail.fileDetails?.album ? (
        <div className="mb-4 flex items-center gap-4" data-testid="file-details">
          {detail.cover ? <img src={detail.cover} alt="Cover" className="song-cover" /> : null}
          {detail.fileDetails?.album ? (
            <p>
              <span className="block text-sm text-soft">Album</span>
              {[detail.fileDetails.album, detail.fileDetails.year].filter(Boolean).join(", ")}
            </p>
          ) : null}
        </div>
      ) : null}
      {detail.astra ? <AstraReport run={detail.astra} /> : null}
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save(new FormData(event.currentTarget));
        }}
      >
        <Field
          label="Song"
          name="title"
          defaultValue={song.title}
          maxLength={200}
          required
          data-testid="details-title"
        />
        <Field
          label="Artist"
          name="artist"
          defaultValue={song.artist ?? ""}
          maxLength={200}
          data-testid="details-artist"
        />
        <div className="field">
          <label htmlFor="details-key">Key</label>
          <select
            id="details-key"
            name="key"
            className="input"
            defaultValue={known ? keyName(known) : ""}
            aria-describedby="details-key-note"
            data-testid="details-key"
          >
            {known ? null : <option value="">Not known</option>}
            {(["major", "minor"] as const).map((mode) => (
              <optgroup key={mode} label={mode === "major" ? "Major" : "Minor"}>
                {keysOf(mode).map((key) => (
                  <option key={key.tonic} value={keyName(key)}>
                    {keyName(key)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p id="details-key-note" className="text-sm text-soft">
            Correct it here if we got it wrong. This changes the name only. To play the song in
            another key, open the tuning.
          </p>
        </div>
        {song.sections.length > 0 ? (
          <fieldset className="grid gap-2">
            <legend className="mb-1.5 font-semibold">Sections</legend>
            {song.sections.map((section) => (
              <label key={section.id} className="grid grid-cols-[6.5rem_1fr] items-center gap-3">
                <span className="text-sm text-soft">
                  {section.endBar - section.startBar === 1
                    ? `Bar ${section.startBar + 1}`
                    : `Bars ${section.startBar + 1} to ${section.endBar}`}
                </span>
                <input
                  className="input"
                  name={section.id}
                  defaultValue={section.name}
                  maxLength={60}
                  required
                />
              </label>
            ))}
          </fieldset>
        ) : null}
        <button type="submit" className="btn btn-main" data-testid="details-save">
          Save
        </button>
      </form>
      {DEMO ? null : (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-sm text-soft" data-testid="made-with">
            {madeWithText(detail.madeWith)}
          </p>
          <button
            type="button"
            className="btn"
            disabled={detail.job !== null}
            onClick={onRedo}
            data-testid="details-redo"
          >
            Work it out again
          </button>
        </div>
      )}
    </Dialog>
  );
}
