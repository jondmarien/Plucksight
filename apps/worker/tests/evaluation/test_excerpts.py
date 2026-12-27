from pathlib import Path

import pytest

from fretsight_worker.evaluation.excerpts import (
    busiest,
    cut,
    cut_spans,
    finished,
    halves,
    together,
)
from fretsight_worker.evaluation.guitarset import LabelledNote


def note(start: float, midi: int = 60, length: float = 0.5) -> LabelledNote:
    return LabelledNote(start, start + length, midi, 0)


def test_the_excerpt_starts_where_most_seconds_have_a_note() -> None:
    # Many notes in one second count once, so a fast solo does not win over a whole verse.
    solo = [5 + i / 100 for i in range(90)]
    verse = [40.5 + i for i in range(30)]
    assert busiest([*solo, *verse], 100) == 40
    assert busiest([1.0, 2.0], 100) == 0, "the earliest, if several are as good"
    assert busiest([1.0], 12) == 0, "a song shorter than an excerpt"


def test_a_part_recorded_twice_counts_once() -> None:
    left = [note(1.0), note(2.0), note(1.0, 64)]
    right = [note(1.03), note(2.06)]
    assert together([left, right]) == [note(1.0), note(1.0, 64), note(2.0), note(2.06)]


def test_a_row_of_quick_repeats_is_not_swallowed() -> None:
    # Each is 40 ms after the one before, but the third is 80 ms after the last one kept.
    assert together([[note(1.0), note(1.04), note(1.08)]]) == [note(1.0), note(1.08)]


def test_notes_are_cut_to_the_time_of_the_excerpt() -> None:
    before, first, last, after = note(9.9, length=5), note(10), note(39.9), note(40)
    kept = cut([before, first, last, after], 10)
    assert [(n.start, n.end) for n in kept] == [(0, 0.5), (pytest.approx(29.9), 30)]


def test_chords_at_the_edges_are_shortened() -> None:
    spans = [(0, 10, "C"), (10, 12, "D"), (12, 39, "E"), (39, 50, "F"), (50, 60, "G")]
    assert cut_spans(spans, 11) == ([(0, 1), (1, 28), (28, 30)], ["D", "E", "F"])


def test_the_halves_share_no_song_and_never_change() -> None:
    names = [f"{i:03}" for i in range(100)]
    tuning, held_out = halves(names, 20)
    assert len(tuning) == len(held_out) == 10
    assert not set(tuning) & set(held_out)
    assert halves(reversed(names), 20) == (tuning, held_out)
    # The split decides what has been tuned on. If this fails, no old held-out score counts.
    assert halves(names, 6) == (["017", "072", "097"], ["008", "015", "032"])


def test_a_folder_that_was_not_finished_is_made_again(tmp_path: Path) -> None:
    labels = tmp_path / "labels"
    with pytest.raises(KeyboardInterrupt), finished(labels) as folder:
        (folder / "first.csv").write_text("half")
        raise KeyboardInterrupt
    assert not labels.exists()

    with finished(labels) as folder:
        (folder / "second.csv").write_text("whole")
    assert [path.name for path in tmp_path.rglob("*")] == ["labels", "second.csv"]
