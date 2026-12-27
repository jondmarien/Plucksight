"""Measures the pipeline on songs by a whole band: with drums, bass, keyboards and often a singer.

    uv run python -m fretsight_worker.evaluation.full_band <folder> --download
    uv run python -m fretsight_worker.evaluation.full_band <folder> --download --half held-out
    uv run python -m fretsight_worker.evaluation.full_band <folder> --source guitar --save new.json

Two sets, each good at what the other is not: `rwc` has real recordings with labels made by ear,
`aam` has exact labels and the guitar on its own, but no real players. Change things on the first
half only. The other one says whether a change helps on songs it was not made for.

What the models hear is kept in `<folder>/heard`, apart for every version of their code, so the
scores of two commits can be compared on one folder. Needs about 1 GB on the disk. Both sets may
only be used without making money (CC BY-NC 4.0 and CC BY 4.0), and stay out of the repository.
"""

from __future__ import annotations

import argparse
import json
import shutil
import statistics
import tempfile
from collections import defaultdict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict
from pathlib import Path
from typing import Any

from fretsight_worker.evaluation import aam, listen, measure, rwc
from fretsight_worker.evaluation.excerpts import SECONDS, Excerpt, halves
from fretsight_worker.evaluation.made_by import made_by
from fretsight_worker.music.interpretation import sure_notes
from fretsight_worker.music.score import build_score
from fretsight_worker.types import Audio, BeatGrid, RawChord, RawNote, Stages, Stems

SETS = {"rwc": (rwc, 60), "aam": (aam, 24)}
"""How many songs of each are used, both halves together."""

SOURCES = {"mix": "Mix", "guitar": "Separated guitar", "stem": "True guitar"}
"""What the note model listens to. The app uses the separated guitar."""

TOLERANCE = measure.WRITTEN_TOLERANCE
"""For heard notes too, unlike on GuitarSet. In `rwc` the sound comes up to 60 ms after its label,
and the notes we hear typically 24 ms after it, so 50 ms would call right notes wrong."""

Scores = dict[str, float]


def main() -> None:
    parser = argparse.ArgumentParser(description="Measure the pipeline on whole bands.")
    parser.add_argument("folder", type=Path)
    parser.add_argument("--set", choices=SETS, action="append", help="default: both")
    parser.add_argument("--half", choices=["tuning", "held-out"], default="tuning")
    parser.add_argument("--source", choices=SOURCES, action="append", help="default: all three")
    parser.add_argument("--download", action="store_true", help="fetch the excerpts first, slow")
    parser.add_argument("--save", type=Path, metavar="FILE", help="the scores of each song, JSON")
    args = parser.parse_args()

    saved: dict[str, Scores] = {}
    for name in args.set or SETS:
        reader, count = SETS[name]
        folder = args.folder / name
        if args.download:
            reader.download_labels(folder)
        tuning, held_out = halves(reader.songs(folder), count)
        songs = tuning if args.half == "tuning" else held_out
        if args.download:
            reader.download(folder, songs)
        ears = Ears(folder, listen.app_stages())
        scores = {
            song: score_excerpt(reader.load(folder, song), ears, args.source or list(SOURCES))
            for song in songs
        }
        print(f"\n### {name}, {len(songs)} songs, {args.half} half\n")
        print(report(scores))
        saved |= {f"{name}/{song}": values for song, values in scores.items()}
    if args.save:
        args.save.write_text(json.dumps(saved, indent=1), encoding="utf-8")


class Ears:
    """What the models hear in an excerpt. Every answer is kept, because listening is slow."""

    def __init__(self, folder: Path, stages: Stages) -> None:
        self._folder = folder
        self._stages = stages
        # Once, now: a run goes on with the code it has when somebody edits the files meanwhile.
        self._beats = f"beats-{made_by(stages.beats)}"
        self._chords = f"chords-{made_by(stages.chords)}"
        self._guitar = f"guitar-{made_by(stages.separator)}"
        self._from_guitar = f"notes-guitar-{made_by(stages.separator, stages.notes)}"
        self._notes = made_by(stages.notes)

    def beats(self, excerpt: Excerpt) -> BeatGrid:
        def hear() -> dict:
            return asdict(self._stages.beats.track(self.sound(excerpt, "mix"), _ignore))

        return BeatGrid(**self._kept(self._beats, excerpt, hear))

    def chords(self, excerpt: Excerpt) -> list[RawChord]:
        def hear() -> list[dict]:
            mix = self.sound(excerpt, "mix")
            found = self._stages.chords.detect(mix, Stems(None, None, None), _ignore)
            return [asdict(chord) for chord in found]

        return [RawChord(**chord) for chord in self._kept(self._chords, excerpt, hear)]

    def notes(self, excerpt: Excerpt, source: str) -> list[RawNote]:
        def hear() -> list[dict]:
            found = self._stages.notes.transcribe(self.sound(excerpt, source), _ignore)
            return [asdict(note) for note in found]

        what = self._from_guitar if source == "guitar" else f"notes-{source}-{self._notes}"
        return [RawNote(**note) for note in self._kept(what, excerpt, hear)]

    def sound(self, excerpt: Excerpt, source: str) -> Audio:
        """The excerpt as the pipeline would get it, or a part of it."""
        folder = self._folder / "sound" / excerpt.name
        target = folder / f"{self._guitar if source == 'guitar' else source}.wav"
        if target.exists():
            return listen.opened(target)
        folder.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=folder) as name:
            unfinished = Path(name) / "sound.wav"
            if source == "guitar":
                mix = self.sound(excerpt, "mix")
                stems = self._stages.separator.separate(mix, Path(name) / "stems", _ignore)
                shutil.copyfile(stems.for_notes(mix).path, unfinished)
            else:
                original = excerpt.audio if source == "mix" else excerpt.stem
                if original is None:
                    raise ValueError(f"{excerpt.name} has no {source}")
                listen.normalize(original, unfinished)
            unfinished.replace(target)
        return listen.opened(target)

    def _kept(self, what: str, excerpt: Excerpt, hear: Callable[[], Any]) -> Any:
        path = self._folder / "heard" / what / f"{excerpt.name}.json"
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(hear()), encoding="utf-8")
        return json.loads(path.read_text(encoding="utf-8"))


def report(scores: Mapping[str, Scores]) -> str:
    """The mean over the songs, given what `score_excerpt` says about each."""
    rows: dict[str, list[float]] = defaultdict(list)
    for song in scores.values():
        for name, value in song.items():
            rows[name].append(value)
    lines = ["| Measure | Songs | Mean | Worst tenth |", "|---|---|---|---|"]
    for name, values in rows.items():
        low = sorted(values)[len(values) // 10]
        lines.append(f"| {name} | {len(values)} | {statistics.fmean(values):.3f} | {low:.3f} |")
    return "\n".join(lines)


def score_excerpt(excerpt: Excerpt, ears: Ears, sources: Sequence[str]) -> Scores:
    grid, chords = ears.beats(excerpt), ears.chords(excerpt)
    result = {"Beats F1": measure.beat_f1(excerpt, grid)}
    result |= _chord_rows("heard", excerpt, measure.heard_chords(chords))
    for source in sources:
        if source == "stem" and excerpt.stem is None:
            continue
        kept = sure_notes(ears.notes(excerpt, source))
        score = build_score(grid, chords, kept, SECONDS * 1000)
        for stage, notes in (
            ("heard", measure.heard_notes(kept)),
            ("written", measure.written_notes(score)),
        ):
            found = measure.note_f1(excerpt, notes, TOLERANCE)
            for name in ("f1", "precision", "recall"):
                result[f"{SOURCES[source]}: notes {stage}, {name}"] = found[name]
        if source == "guitar":
            result |= _chord_rows("written", excerpt, measure.written_chords(score))
    return result


def _chord_rows(
    stage: str, excerpt: Excerpt, found: tuple[list[tuple[float, float]], list[str]]
) -> Scores:
    scores = measure.chord_scores(excerpt, *found)
    return {
        f"Chords {stage}, {name}": scores[name] for name in ("root", "majmin") if name in scores
    }


def _ignore(_progress: float) -> None:
    """No progress bar here."""


if __name__ == "__main__":
    main()
