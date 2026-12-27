"""From what the model for verses and choruses hears to parts, with the model replaced by a fake."""

from __future__ import annotations

from itertools import pairwise
from pathlib import Path

import numpy as np
import pytest

from fretsight_worker.models import song_former
from fretsight_worker.models.pcm import write_stereo
from fretsight_worker.models.song_former import (
    FRAMES_PER_SECOND,
    NAMES,
    SongFormerSections,
    find_borders,
    to_sections,
)
from fretsight_worker.types import SAMPLE_RATE, Audio, JobCancelled, StageError

ORDER = list(NAMES.values())


def heard(*parts: tuple[float, str | None], seconds: float) -> tuple[np.ndarray, np.ndarray]:
    """What the model says of a song with these parts: (start in seconds, name)."""
    count = round(seconds * FRAMES_PER_SECOND)
    borders = np.linspace(0.02, 0.01, count, dtype=np.float32)
    classes = np.full((count, len(NAMES)), 0.05, np.float32)
    starts = [round(start * FRAMES_PER_SECOND) for start, _ in parts]
    for (start, end), (_, name) in zip(pairwise([*starts, count]), parts, strict=True):
        borders[start] = 0.9
        classes[start:end, ORDER.index(name)] = 0.8
    return borders, classes


def parts_of(*parts: tuple[float, str | None], seconds: float) -> list[tuple[int, str]]:
    found = to_sections(*heard(*parts, seconds=seconds))
    return [(round(section.start_ms / 1000), section.name) for section in found]


def test_every_part_gets_its_name() -> None:
    form = [(0, "Intro"), (15, "Verse"), (45, "Chorus"), (75, "Verse"), (105, "Outro")]
    assert parts_of(*form, seconds=130) == form


def test_of_two_borders_close_together_the_clearer_one_counts() -> None:
    borders, _ = heard((0, "Verse"), (30, "Chorus"), seconds=60)
    borders[round(35 * FRAMES_PER_SECOND)] = 0.6
    assert find_borders(borders) == [round(30 * FRAMES_PER_SECOND)]
    assert find_borders(np.zeros(100, np.float32)) == []


def test_silence_belongs_to_the_part_next_to_it() -> None:
    form = [(0, None), (14, "Intro"), (30, "Verse"), (60, None), (75, "Chorus"), (110, None)]
    assert parts_of(*form, seconds=130) == [(0, "Intro"), (30, "Verse"), (75, "Chorus")]
    assert parts_of((0, None), seconds=30) == []


def test_a_tiny_part_at_an_end_is_a_mistake() -> None:
    form = [(0, "Intro"), (0.6, "Chorus"), (30, "Verse"), (59.6, "Outro")]
    assert parts_of(*form, seconds=60) == [(0, "Chorus"), (30, "Verse")]


def test_the_same_name_twice_stays_two_parts_except_for_a_short_end() -> None:
    form = [(0, "Verse"), (9, "Verse"), (30, "Chorus"), (50, "Chorus"), (71, "Chorus")]
    assert parts_of(*form, seconds=80) == [(0, "Verse"), (30, "Chorus"), (50, "Chorus")]


class FakeModel:
    def __init__(self, *, fails_on: tuple[str, ...] = ()) -> None:
        self.fails_on = fails_on
        self.device = "cpu"

    def move_to(self, device: str) -> None:
        self.device = device

    def prepare(self, samples: np.ndarray) -> np.ndarray:
        return samples.mean(axis=0)

    def hear(self, _: np.ndarray, report) -> tuple[np.ndarray, np.ndarray]:
        report(0.5)
        if self.device in self.fails_on:
            raise RuntimeError("out of memory")
        return heard((0, "Verse"), (15, "Chorus"), seconds=30)


def song(folder: Path, seconds: float = 30) -> Audio:
    path = folder / "song.wav"
    write_stereo(path, np.zeros((2, round(seconds * SAMPLE_RATE)), np.float32))
    return Audio(path, seconds * 1000)


def test_a_failing_graphics_card_gives_way_to_the_processor(tmp_path: Path) -> None:
    namer = SongFormerSections("cuda", load=lambda: FakeModel(fails_on=("cuda",)))
    seen: list[float] = []
    assert [s.name for s in namer.find(song(tmp_path), seen.append)] == ["Verse", "Chorus"]
    assert namer.device_used == "cpu"
    assert seen == sorted(seen)
    assert (seen[0], seen[-1]) == (0, 1)


def test_a_failure_on_the_processor_is_explained(tmp_path: Path) -> None:
    namer = SongFormerSections(load=lambda: FakeModel(fails_on=("cpu",)))
    with pytest.raises(StageError, match="verses and choruses"):
        namer.find(song(tmp_path), lambda _: None)


def test_next_to_nothing_has_no_parts_and_needs_no_model(tmp_path: Path) -> None:
    def load() -> FakeModel:
        raise AssertionError("not needed")

    assert SongFormerSections(load=load).find(song(tmp_path, 0.05), lambda _: None) == []


def test_it_can_be_cancelled(tmp_path: Path) -> None:
    def report(value: float) -> None:
        if value:
            raise JobCancelled("gone")

    with pytest.raises(JobCancelled):
        SongFormerSections(load=FakeModel).find(song(tmp_path), report)


def test_a_long_recording_is_cut_and_a_scrap_at_its_end_left_out() -> None:
    size = song_former.SHORT_SECONDS * song_former.MODEL_RATE
    cut = song_former._cut(np.zeros(2 * size + 500), song_former.SHORT_SECONDS)
    assert [len(piece) for piece in cut] == [size, size]
