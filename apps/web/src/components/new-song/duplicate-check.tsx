import type { SongSummary } from "@fretsight/schema";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";
import { songsQuery } from "../../lib/api/queries.ts";
import { type Duplicate, findDuplicates, type NewSong, type SameAs } from "../../lib/duplicates.ts";
import { formatDate } from "../../lib/format.ts";
import { madeWithText, VERSION } from "../../lib/version.ts";
import { Dialog } from "../ui/dialog.tsx";

const SHOWN = 4;
const REASONS: Record<SameAs, string> = {
  video: "Same video",
  file: "Same file",
  recording: "Same recording",
  song: "Same song and artist",
  version: "Same song, another length",
  name: "Same name",
};

/** Looks for a new song among those there are, and asks before it is added a second time. */
export function useDuplicateCheck() {
  const client = useQueryClient();
  const [found, setFound] = useState<{ songs: Duplicate[]; add: () => void } | null>(null);

  const looking = useRef(false);
  /** `add` gets what `added` brought. */
  const before = async <T extends NewSong>(
    added: Promise<T>,
    add: (song: T) => void,
  ): Promise<void> => {
    // A second press while the list loads would add the song twice.
    if (looking.current) return;
    looking.current = true;
    // Fresh, because another device may have added it. A list that does not load stops nobody.
    const [songs, song] = await Promise.all([
      client
        .fetchQuery({ ...songsQuery, staleTime: 0, retry: false })
        .catch((): SongSummary[] => []),
      added,
    ]);
    looking.current = false;
    const duplicates = findDuplicates(songs, song);
    if (duplicates.length === 0) add(song);
    else setFound({ songs: duplicates, add: () => add(song) });
  };

  const close = (): void => setFound(null);
  const dialog: ReactNode = found ? (
    <DuplicateDialog
      found={found.songs}
      onClose={close}
      onAdd={() => {
        close();
        found.add();
      }}
    />
  ) : null;
  return { before, dialog };
}

interface DuplicateDialogProps {
  found: Duplicate[];
  onClose: () => void;
  onAdd: () => void;
}

function DuplicateDialog({ found, onClose, onAdd }: DuplicateDialogProps) {
  const isSure = found.some(({ same }) => same !== "name" && same !== "version");
  const isOld = found.some(({ song }) => song.status === "ready" && song.madeWith !== VERSION);
  return (
    <Dialog
      title={isSure ? "You already have this song" : "You may already have this song"}
      onClose={onClose}
      testId="duplicate-dialog"
    >
      <div className="grid gap-5">
        <ul className="grid gap-3">
          {found.slice(0, SHOWN).map(({ song, same }) => (
            <li
              key={song.id}
              className="flex flex-wrap items-center justify-between gap-3"
              data-testid="duplicate"
            >
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-song text-lg font-semibold">{song.title}</p>
                <p className="text-sm text-soft">
                  {[REASONS[same], song.artist, `added ${formatDate(song.createdAt)}`]
                    .filter(Boolean)
                    .join(", ")}
                </p>
                <p className="text-sm text-soft" data-testid="duplicate-version">
                  {song.status === "ready" ? madeWithText(song.madeWith) : "No tab yet"}
                </p>
              </div>
              <Link to="/songs/$songId" params={{ songId: song.id }} className="btn">
                Open it
              </Link>
            </li>
          ))}
        </ul>
        {found.length > SHOWN ? (
          <p className="text-sm text-soft">And {found.length - SHOWN} more.</p>
        ) : null}
        {isOld ? (
          <p>
            You have Plucksight {VERSION} now. For a new tab, open the song and choose{" "}
            <strong>Work it out again</strong>. You do not have to add it a second time.
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-main"
            onClick={onAdd}
            data-testid="add-duplicate"
          >
            Add it anyway
          </button>
        </div>
      </div>
    </Dialog>
  );
}
