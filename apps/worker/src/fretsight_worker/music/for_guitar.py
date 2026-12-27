"""Turns a song without a guitar into something a guitar can play.

What the other instruments or the singer play becomes the upper voice, and the chords give the bass.
It is an arrangement: nobody played it like this, and its name says so.
"""

from __future__ import annotations

from collections.abc import Sequence, Set
from dataclasses import replace

from fretsight_worker.contracts import Bar, ChordEvent
from fretsight_worker.music.tab import written_length
from fretsight_worker.music.theory import parse_chord
from fretsight_worker.music.timeline import bar_starts, bar_ticks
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
_BASS_CONFIDENCE = 0.0
"""Nobody heard this note. The hand holds on to the lowest note of a chord, so only the least
weight makes it give up this bass before a note that was clearly heard."""


def coverage(notes: Sequence[RawNote], grid: BeatGrid, duration_ms: float) -> float:
    """The share of the song, in steps of four beats, in which a note starts."""
    lines = grid.beats_ms[::_BEATS] if len(grid.beats_ms) > _BEATS else []
    if not lines:
        lines = [i * 2000.0 for i in range(max(1, round(duration_ms / 2000)))]
    elif len(lines) > 1:
        # The beats can start late, after an intro of one instrument, and stop early.
        step = lines[1] - lines[0]
        while lines[0] >= step / 2:
            lines.insert(0, max(0.0, lines[0] - step))
        lines[0] = 0.0
        step = lines[-1] - lines[-2]
        while duration_ms - lines[-1] >= 1.5 * step:
            lines.append(lines[-1] + step)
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
    basses = []
    for event in chords:
        chord = parse_chord(event.symbol)
        at = starts[event.bar] + event.tick
        if chord is None or any(start <= at < end for start, end in low):
            continue
        midi = _LOWEST_BASS + (chord.bass - _LOWEST_BASS) % 12
        basses.append(GridNote(event.bar, event.tick, event.durationTicks, midi, _BASS_CONFIDENCE))
    onsets = {(note.bar, note.tick) for note in (*notes, *basses)}
    basses = [_keep_rest(bass, notes, onsets, bars[bass.bar]) for bass in basses]
    return sorted([*notes, *basses], key=lambda note: (note.bar, note.tick, note.midi))


def _keep_rest(
    bass: GridNote, notes: Sequence[GridNote], onsets: Set[tuple[int, int]], bar: Bar
) -> GridNote:
    """All notes of a beat in a tab share one length, so a long bass would hold a short melody
    note through its rest. Where a rest follows, the bass ends with the melody."""
    together = [n.duration_ticks for n in notes if (n.bar, n.tick) == (bass.bar, bass.tick)]
    later = [tick for index, tick in onsets if index == bass.bar and tick > bass.tick]
    space = min(later, default=bar_ticks(bar)) - bass.tick
    if not together or written_length(max(together), space) == space:
        return bass
    return replace(bass, duration_ticks=min(bass.duration_ticks, max(together)))
