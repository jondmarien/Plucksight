"""Turns a song without a guitar into something a guitar can play.

What the other instruments or the singer play becomes the upper voice, and the chords give the bass.
It is an arrangement: nobody played it like this, and its name says so.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from fretsight_worker.contracts import Bar, ChordEvent
from fretsight_worker.music.theory import parse_chord
from fretsight_worker.music.timeline import bar_starts
from fretsight_worker.types import BeatGrid, GridNote, RawNote

ARRANGED = "Arranged for guitar"
"""The name of the original version of such a song. The web app shows it instead of "Original"."""

_HARDLY_PLAYS = 0.25
"""Share of the song in which the guitar has a note. Of 84 test songs with a guitar one is just
below 0.3 and all others are above, and one of Jon's songs with hardly any guitar has 0.19."""
_SURE = 0.4
_BEATS = 4

_LOW, _HIGH = 52, 76
"""E3 to E5: room for a bass below, and no higher than the twelfth fret."""
_LOWEST_BASS = 40
_BASS_CONFIDENCE = 0.5
"""Less than most notes that were heard, so the hand gives up the bass first."""


def coverage(notes: Sequence[RawNote], grid: BeatGrid, duration_ms: float) -> float:
    """The share of the song, in steps of four beats, in which a note starts."""
    lines = grid.beats_ms[::_BEATS] if len(grid.beats_ms) > _BEATS else []
    if not lines:
        lines = [i * 2000.0 for i in range(max(1, round(duration_ms / 2000)))]
    ends = [*lines[1:], duration_ms]
    starts = sorted(note.start_ms for note in notes if note.confidence >= _SURE)
    filled = sum(
        any(line <= start < end for start in starts) for line, end in zip(lines, ends, strict=True)
    )
    return filled / len(lines)


def hardly_plays(notes: Sequence[RawNote], grid: BeatGrid, duration_ms: float) -> bool:
    return coverage(notes, grid, duration_ms) < _HARDLY_PLAYS


def into_reach(notes: Sequence[RawNote]) -> list[RawNote]:
    """Moves the whole part by octaves to where most of it fits, so a melody keeps its shape."""

    def fitting(octaves: int) -> tuple[int, int]:
        inside = sum(_LOW <= note.midi + 12 * octaves <= _HIGH for note in notes)
        return inside, -abs(octaves)

    best = max(range(-3, 4), key=fitting) if notes else 0
    return [replace(note, midi=note.midi + 12 * best) for note in notes]


def with_bass(
    notes: Sequence[GridNote], chords: Sequence[ChordEvent], bars: Sequence[Bar]
) -> list[GridNote]:
    """Adds the bass note of each chord where it starts, unless something low sounds there."""
    starts = bar_starts(bars)
    low = [
        (starts[note.bar] + note.tick, starts[note.bar] + note.tick + note.duration_ticks)
        for note in notes
        if note.midi < _LOW
    ]
    added = []
    for event in chords:
        chord = parse_chord(event.symbol)
        at = starts[event.bar] + event.tick
        if chord is None or any(start <= at < end for start, end in low):
            continue
        midi = _LOWEST_BASS + (chord.bass - _LOWEST_BASS) % 12
        added.append(GridNote(event.bar, event.tick, event.durationTicks, midi, _BASS_CONFIDENCE))
    return sorted([*notes, *added], key=lambda note: (note.bar, note.tick, note.midi))
