import pytest
from music.music_checks import chord, even_bars

from fretsight_worker.music.for_guitar import coverage, hardly_plays, into_reach, with_bass
from fretsight_worker.types import BeatGrid, GridNote, RawNote

GRID = BeatGrid([i * 500.0 for i in range(32)], [i * 2000.0 for i in range(8)])
LENGTH = 16_000.0


def note(at: float, midi: int = 60, confidence: float = 0.9) -> RawNote:
    return RawNote(at, at + 400, midi, confidence)


def test_coverage_counts_the_parts_of_the_song_with_a_note() -> None:
    assert coverage([], GRID, LENGTH) == 0
    # Many notes in one place count once.
    assert coverage([note(i * 10.0) for i in range(100)], GRID, LENGTH) == pytest.approx(1 / 8)
    assert coverage([note(i * 2000.0 + 100) for i in range(8)], GRID, LENGTH) == 1
    assert coverage([note(0, confidence=0.3)], GRID, LENGTH) == 0, "too doubtful to count"


def test_coverage_needs_no_beats() -> None:
    assert coverage([note(0), note(2500)], BeatGrid([], []), 8000) == pytest.approx(0.5)
    assert coverage([], BeatGrid([], []), 0) == 0


def test_a_guitar_that_plays_a_quarter_of_the_song_is_a_guitar() -> None:
    assert hardly_plays([note(0)], GRID, LENGTH)
    assert not hardly_plays([note(0), note(9000)], GRID, LENGTH)


@pytest.mark.parametrize("start", [28, 40, 64, 88, 100])
def test_a_part_moves_by_octaves_and_keeps_its_shape(start: int) -> None:
    steps = [0, 4, 7, 12, 7]
    moved = [n.midi for n in into_reach([note(0, start + step) for step in steps])]
    assert [midi - moved[0] for midi in moved] == steps
    assert (moved[0] - start) % 12 == 0
    assert all(52 <= midi <= 76 for midi in moved)


def test_a_part_that_already_fits_stays() -> None:
    part = [note(0, 55), note(500, 67)]
    assert into_reach(part) == part
    assert into_reach([]) == []


def test_each_chord_gets_its_bass_unless_something_low_sounds() -> None:
    chords = [chord("C", 0), chord("G/B", 1), chord("N.C.", 2), chord("Em", 3)]
    melody = [GridNote(0, 960, 960, 64, 0.9), GridNote(3, 0, 1920, 45, 0.9)]
    result = with_bass(melody, chords, even_bars(4))
    assert [(n.bar, n.tick, n.midi) for n in result] == [
        (0, 0, 48),
        (0, 960, 64),
        (1, 0, 47),
        (3, 0, 45),
    ]
