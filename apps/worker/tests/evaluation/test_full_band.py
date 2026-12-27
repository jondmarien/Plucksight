"""The measure for whole bands, with invented songs and models that remember what they heard."""

from __future__ import annotations

import json
import wave
from dataclasses import dataclass, field, replace
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

pytest.importorskip("mir_eval", reason="needs the eval extra")

from fretsight_worker.evaluation import full_band, made_by
from fretsight_worker.evaluation.excerpts import SECONDS, Excerpt
from fretsight_worker.evaluation.full_band import Ears, report, score_excerpt
from fretsight_worker.evaluation.guitarset import LabelledNote
from fretsight_worker.models.beat_this import BeatThisTracker
from fretsight_worker.models.guitar_gaps import GuitarGapsTranscriber
from fretsight_worker.models.pcm import read_stereo, write_stereo
from fretsight_worker.types import SAMPLE_RATE, BeatGrid, RawChord, RawNote, Stages, Stems

PITCHES = [60, 62, 64, 67]


@dataclass
class Fake:
    name: str = "fake"
    version: str = "1"
    heard: list[str] = field(default_factory=list)


class Separator(Fake):
    """Finds a guitar half as loud as the mix."""

    def separate(self, audio, out_dir, report) -> Stems:
        self.heard.append(audio.path.stem)
        out_dir.mkdir()
        write_stereo(out_dir / "guitar.wav", read_stereo(audio.path) / 2)
        return Stems(None, None, out_dir / "guitar.wav")


class NoGuitar(Fake):
    def separate(self, audio, out_dir, report) -> Stems:
        return Stems(None, None, None)


class HiddenGuitar(Separator):
    """The rest of the band, where the guitar is, is a fifth as loud as the mix."""

    def separate(self, audio, out_dir, report) -> Stems:
        stems = super().separate(audio, out_dir, report)
        write_stereo(out_dir / "rest.wav", read_stereo(audio.path) / 5)
        return replace(stems, rest=out_dir / "rest.wav")


class Beats(Fake):
    def track(self, audio, report) -> BeatGrid:
        beats = [i * 500.0 for i in range(SECONDS * 2)]
        return BeatGrid(beats, beats[::4])


class Chords(Fake):
    def detect(self, audio, stems, report) -> list[RawChord]:
        return [RawChord(0, SECONDS * 1000, "C", 0.9)]


class Notes(Fake):
    """Hears each note 55 ms late, and one that is too doubtful to be written."""

    def transcribe(self, guitar, report) -> list[RawNote]:
        self.heard.append(f"{guitar.path.stem} {np.abs(read_stereo(guitar.path)).max():.2f}")
        late = [RawNote(i * 500 + 55, i * 500 + 480, p, 0.9) for i, p in enumerate(PITCHES * 15)]
        return [*late, RawNote(55, 480, 72, 0.39)]


def stages(**changes: object) -> Stages:
    usual = Stages(Separator(), Beats(), Chords(), Notes())
    return replace(usual, **changes)


@pytest.fixture
def excerpt(tmp_path: Path) -> Excerpt:
    path = tmp_path / "song.wav"
    write_stereo(path, np.full((2, SECONDS * SAMPLE_RATE), 0.5, np.float32))
    return Excerpt(
        name="song",
        audio=path,
        notes=[LabelledNote(i / 2, i / 2 + 0.4, p, 0) for i, p in enumerate(PITCHES * 15)],
        beats=[i / 2 for i in range(SECONDS * 2)],
        chord_intervals=[(0, SECONDS)],
        chord_labels=["C:maj"],
        guitars=1,
        others=[],
        stem=None,
    )


def test_notes_count_within_100_ms_and_doubtful_ones_not_at_all(
    tmp_path: Path, excerpt: Excerpt
) -> None:
    scores = score_excerpt(excerpt, Ears(tmp_path, stages()), ["guitar", "stem"])
    assert scores["Separated guitar: notes heard, f1"] == 1.0
    assert scores["Separated guitar: notes heard, precision"] == 1.0
    assert scores["Separated guitar: notes written, f1"] == 1.0
    assert scores["Chords written, root"] == pytest.approx(1.0)
    assert not any(name.startswith(("Mix", "True guitar")) for name in scores)


def test_the_note_model_hears_what_the_app_would_give_it(tmp_path: Path, excerpt: Excerpt) -> None:
    chosen = stages()
    Ears(tmp_path, chosen).notes(excerpt, "guitar")
    Ears(tmp_path, chosen).notes(excerpt, "mix")
    assert [heard.split()[-1] for heard in chosen.notes.heard] == ["0.25", "0.50"]
    without = stages(separator=NoGuitar("none"))
    Ears(tmp_path, without).notes(excerpt, "guitar")
    assert [heard.split()[-1] for heard in without.notes.heard] == ["0.50"], "the mix"
    hidden = stages(separator=HiddenGuitar("hidden"))
    Ears(tmp_path, hidden).notes(excerpt, "guitar")
    assert [heard.split()[-1] for heard in hidden.notes.heard] == ["0.10"]


def test_nothing_is_heard_twice_by_the_same_code(tmp_path: Path, excerpt: Excerpt) -> None:
    chosen = stages()
    first, again = (Ears(tmp_path, chosen).notes(excerpt, "guitar") for _ in range(2))
    assert first == again
    assert len(chosen.notes.heard) == len(chosen.separator.heard) == 1


def test_a_changed_note_model_listens_again_to_the_same_guitar(
    tmp_path: Path, excerpt: Excerpt
) -> None:
    old, new = stages(), stages(notes=Notes(version="2"))
    for chosen in (old, new, old):
        ears = Ears(tmp_path, chosen)
        ears.beats(excerpt)
        ears.notes(excerpt, "guitar")
    assert (len(old.notes.heard), len(new.notes.heard)) == (1, 1), "old answers stay as well"
    assert new.separator.heard == []
    assert len(list((tmp_path / "heard").glob("beats-*"))) == 1


def test_a_changed_separator_changes_only_what_comes_from_it(
    tmp_path: Path, excerpt: Excerpt
) -> None:
    old, new = stages(), stages(separator=Separator(version="2"))
    for chosen in (old, new):
        ears = Ears(tmp_path, chosen)
        ears.notes(excerpt, "guitar")
        ears.notes(excerpt, "mix")
    assert len(old.notes.heard) == 2
    assert len(new.separator.heard) == len(new.notes.heard) == 1


def test_a_separation_that_fails_leaves_nothing_behind(tmp_path: Path, excerpt: Excerpt) -> None:
    class Broken(Fake):
        def separate(self, audio, out_dir, report) -> Stems:
            raise RuntimeError

    with pytest.raises(RuntimeError):
        Ears(tmp_path, stages(separator=Broken())).notes(excerpt, "guitar")
    assert [path.name for path in (tmp_path / "sound" / "song").iterdir()] == ["mix.wav"]


def test_the_code_of_a_stage_and_what_it_uses_give_it_its_name(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    notes, beats = GuitarGapsTranscriber(), BeatThisTracker()
    before = made_by.made_by(notes), made_by.made_by(beats)
    read = Path.read_text

    def edited(name: str):
        def reading(path: Path, *args: object, **options: object) -> str:
            return read(path, *args, **options) + ("\n# new" if path.name == name else "")

        return reading

    monkeypatch.setattr(Path, "read_text", edited("guitar_gaps.py"))
    assert made_by.made_by(notes) != before[0]
    assert made_by.made_by(beats) == before[1]
    monkeypatch.setattr(Path, "read_text", edited("pcm.py"))
    assert made_by.made_by(notes) != before[0], "both read their audio with it"
    assert made_by.made_by(beats) != before[1]
    monkeypatch.setattr(Path, "read_text", read)
    assert (made_by.made_by(notes), made_by.made_by(beats)) == before


def test_a_song_without_a_score_does_not_count_as_zero() -> None:
    table = report({"a": {"F1": 1.0, "majmin": 0.5}, "b": {"F1": 0.5}})
    assert "| F1 | 2 | 0.750 | 0.500 |" in table
    assert "| majmin | 1 | 0.500 | 0.500 |" in table


def test_the_scores_of_each_song_are_saved(
    tmp_path: Path, excerpt: Excerpt, monkeypatch: pytest.MonkeyPatch, capsys
) -> None:
    loaded = []

    def load(folder: Path, song: str) -> Excerpt:
        loaded.append(song)
        return replace(excerpt, name=song)

    reader = SimpleNamespace(songs=lambda _: ["1", "2", "3", "4", "5"], load=load)
    monkeypatch.setattr(full_band, "SETS", {"rwc": (reader, 4), "aam": (reader, 2)})
    monkeypatch.setattr(full_band.listen, "app_stages", stages)
    target = tmp_path / "scores.json"

    def run(*options: str) -> dict:
        arguments = ["full_band", str(tmp_path), "--source", "guitar", "--save", str(target)]
        monkeypatch.setattr("sys.argv", [*arguments, *options])
        full_band.main()
        return json.loads(target.read_text(encoding="utf-8"))

    tuning = run()
    assert [name.split("/")[0] for name in tuning] == ["rwc", "rwc", "aam"]
    assert all(song["Separated guitar: notes written, f1"] == 1.0 for song in tuning.values())
    assert "### aam, 1 songs, tuning half" in capsys.readouterr().out
    seen = set(loaded)
    held_out = run("--half", "held-out", "--set", "rwc")
    assert len(held_out) == 2
    assert not set(held_out) & set(tuning)
    assert seen == {name.split("/")[1] for name in tuning}, "the other half stays closed"


def test_the_sounds_are_what_the_pipeline_reads(tmp_path: Path, excerpt: Excerpt) -> None:
    for source in ("mix", "guitar"):
        with wave.open(str(Ears(tmp_path, stages()).sound(excerpt, source).path)) as file:
            assert (file.getframerate(), file.getnchannels()) == (SAMPLE_RATE, 2)
    with pytest.raises(ValueError, match="no stem"):
        Ears(tmp_path, stages()).sound(excerpt, "stem")
