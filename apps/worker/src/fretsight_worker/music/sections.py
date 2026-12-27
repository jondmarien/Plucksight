"""Splits a song into parts by the chord sequences that come back.

Chords show where a part repeats, not whether it is a verse or a chorus, so repeated parts get
neutral names that the user can change.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import groupby, pairwise
from string import ascii_uppercase

from fretsight_worker.contracts import Bar, ChordEvent, Section
from fretsight_worker.music.theory import parse_chord
from fretsight_worker.music.timeline import bar_ticks

MAX_SECTIONS = 100
_PHRASE = 4
"""Bars per phrase in nearly all songs with chords."""
_ALIKE = 0.625
"""Share of a phrase that must match to count as the same."""
_STRAY = 0.35
"""What a bar outside of any phrase costs. A phrase that nothing before it is like costs 1."""
_KEPT = 12
"""Ways to cut the song that are followed at the same time."""
_LONGEST = 16
"""Bars that two parts may have together to become one."""
_TOGETHER = 0.6
"""Share of the time that two parts must come together for that."""
# These four are from 435 songs of McGill Billboard, and were checked on 434 others. See HANDOFF.md.
_HALVES = 2
_STRAY_KIND = -1

type _BarChords = tuple[tuple[int, bool] | None, ...]
"""Root and minor of the chord in each half of a bar."""
type _Part = tuple[int, int, int]
"""(kind, first bar, end)."""


def find_sections(chords: Sequence[ChordEvent], bars: Sequence[Bar]) -> list[Section]:
    """Ordered sections that cover all bars. Empty when there are no chords to compare."""
    harmony = _harmony(chords, bars)
    sounding = [i for i, bar in enumerate(harmony) if any(bar)]
    if not sounding:
        return []
    first, last = sounding[0], sounding[-1] + 1
    parts = _joined(_merged(_phrases(harmony[first:last])))
    sections = _named([(kind, first + start, first + end) for kind, start, end in parts])
    if first > 0:
        sections.insert(0, ("Intro", 0, first))
    if last < len(bars):
        sections.append(("Outro", last, len(bars)))
    return section_list(sections) if len(sections) <= MAX_SECTIONS else []


def section_list(parts: Sequence[tuple[str, int, int]]) -> list[Section]:
    """From (name, first bar, end)."""
    return [
        Section(id=f"sec-{i}", name=name, startBar=start, endBar=end)
        for i, (name, start, end) in enumerate(parts)
    ]


def _harmony(chords: Sequence[ChordEvent], bars: Sequence[Bar]) -> list[_BarChords]:
    """What sounds in each half bar. Extensions are ignored: detectors hear them on and off."""
    slots: list[list[dict[tuple[int, bool], int]]] = [[{} for _ in range(_HALVES)] for _ in bars]
    for event in chords:
        chord = parse_chord(event.symbol)
        if chord is None or event.bar >= len(bars):
            continue
        half = bar_ticks(bars[event.bar]) / _HALVES
        name = (chord.root, chord.minor)
        for i, slot in enumerate(slots[event.bar]):
            shared = min(event.tick + event.durationTicks, (i + 1) * half) - max(
                event.tick, i * half
            )
            if shared > 0:
                slot[name] = slot.get(name, 0) + round(shared)
    return [
        tuple(min(slot, key=lambda n: (-slot[n], n)) if slot else None for slot in bar)
        for bar in slots
    ]


@dataclass(frozen=True)
class _Cut:
    """One way to cut the song up to some bar."""

    cost: float
    kinds: tuple[int, ...]
    """Where the first phrase of each kind starts."""
    parts: tuple[_Part, ...]


def _phrases(harmony: list[_BarChords]) -> list[_Part]:
    """Four-bar phrases, cut so that the most of them repeat.

    A song does not keep to a grid of four bars: one bar more before the second verse, and nothing
    after it would match. So a phrase may start at any bar, and the bars in between cost a little.
    """
    size = len(harmony)
    # By end, then by what decides how it goes on. Only the cheapest of those is kept.
    ways: list[dict[object, _Cut]] = [{} for _ in range(size + 1)]
    ways[0][()] = _Cut(0, (), ())

    def keep(end: int, cut: _Cut) -> None:
        key = (cut.kinds, cut.parts[-1][0] if cut.parts else None)
        if key not in ways[end] or cut.cost < ways[end][key].cost:
            ways[end][key] = cut

    for start in range(size):
        for cut in sorted(ways[start].values(), key=_cheapest)[:_KEPT]:
            end = start + _PHRASE
            if end <= size:
                phrase = harmony[start:end]
                likeness, kind = max(
                    (
                        (_likeness(harmony[at : at + _PHRASE], phrase), -i)
                        for i, at in enumerate(cut.kinds)
                    ),
                    default=(0.0, 0),
                )
                if likeness >= _ALIKE:
                    cost, kinds, kind = cut.cost + 1 - likeness, cut.kinds, -kind
                else:
                    cost, kinds, kind = cut.cost + 1, (*cut.kinds, start), len(cut.kinds)
                keep(end, _Cut(cost, kinds, (*cut.parts, (kind, start, end))))
            keep(start + 1, _with_stray_bar(cut, start))
    parts = list(min(ways[size].values(), key=_cheapest).parts)
    # Stray bars at the start belong to what comes after them.
    if len(parts) > 1 and parts[0][0] == _STRAY_KIND:
        parts[:2] = [(parts[1][0], 0, parts[1][2])]
    return parts


def _cheapest(cut: _Cut) -> tuple[float, int]:
    return (cut.cost, len(cut.kinds))


def _with_stray_bar(cut: _Cut, bar: int) -> _Cut:
    """The bar goes to the part before it."""
    kind, start, _ = cut.parts[-1] if cut.parts else (_STRAY_KIND, bar, bar)
    return _Cut(cut.cost + _STRAY, cut.kinds, (*cut.parts[:-1], (kind, start, bar + 1)))


def _likeness(a: list[_BarChords], b: list[_BarChords]) -> float:
    same = [x == y for p, q in zip(a, b, strict=True) for x, y in zip(p, q, strict=True)]
    return sum(same) / len(same)


def _merged(parts: Sequence[_Part]) -> list[_Part]:
    """The same kind twice in a row is one part."""
    groups = [list(group) for _, group in groupby(parts, key=lambda part: part[0])]
    return [(group[0][0], group[0][1], group[-1][2]) for group in groups]


def _joined(parts: list[_Part]) -> list[_Part]:
    """Short parts that mostly come together are one part, like the two halves of a verse."""
    while True:
        often = Counter(kind for kind, _, _ in parts)
        longest = {kind: 0 for kind in often}
        for kind, start, end in parts:
            longest[kind] = max(longest[kind], end - start)
        pairs = Counter((a[0], b[0]) for a, b in pairwise(parts))
        wanted = [
            (-count, longest[a] + longest[b], a, b)
            for (a, b), count in pairs.items()
            if longest[a] + longest[b] <= _LONGEST and count >= _TOGETHER * max(often[a], often[b])
        ]
        if not wanted:
            return parts
        _, _, a, b = min(wanted)
        joined: list[_Part] = []
        together = max(often) + 1
        for kind, start, end in parts:
            if kind == b and joined and joined[-1][0] == a:
                joined[-1] = (together, joined[-1][1], end)
            else:
                joined.append((kind, start, end))
        parts = _merged(joined)


def _named(parts: list[tuple[int, int, int]]) -> list[tuple[str, int, int]]:
    letters: dict[int, str] = {}
    for kind, _, _ in parts:
        number = len(letters)
        repeat = number // len(ascii_uppercase)
        letter = ascii_uppercase[number % len(ascii_uppercase)] + (
            str(repeat + 1) if repeat else ""
        )
        letters.setdefault(kind, f"Part {letter}")
    return [(letters[kind], start, end) for kind, start, end in parts]
