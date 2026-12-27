"""Backing tracks are the mix minus a stem: model outputs do not add back up to the mix."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from fretsight_worker.models.pcm import Samples, write_stereo
from fretsight_worker.types import Stems

MIN_GUITAR_SHARE = 0.003
"""Energy compared with the mix, about -25 dB. A stem below this holds leakage, not a guitar."""

FAINT_GUITAR_SHARE = 0.01
"""-20 dB. The guitar below this is mostly in other stems, so the notes are taken from everything
but the singer, the bass and the drums. Of 42 songs to tune on, 7 are below it, and all 7 got better
notes. With a higher limit more songs gain, but on the whole more of the notes are wrong."""


def is_faint(guitar: Samples, mix: Samples) -> bool:
    return _energy(guitar) < FAINT_GUITAR_SHARE * _energy(mix)


def write_stems(
    mix: Samples,
    *,
    guitar: Samples,
    vocals: Samples,
    rhythm: Samples | None = None,
    out_dir: Path,
) -> Stems:
    """Without a guitar the guitar tracks are None.

    The model sometimes files a guitar under piano or "other", which leaves its guitar stem empty.
    With `rhythm`, the bass and drums, there is a file to look for its notes in.
    """
    if any(stem.shape != mix.shape for stem in (guitar, vocals, rhythm) if stem is not None):
        raise ValueError("Stems must have the same length as the mix")
    out_dir.mkdir(parents=True, exist_ok=True)

    def write(name: str, samples: Samples) -> Path:
        path = out_dir / name
        write_stereo(path, samples)
        return path

    has_guitar = _energy(guitar) >= MIN_GUITAR_SHARE * _energy(mix)
    return Stems(
        instrumental=write("instrumental.wav", mix - vocals),
        guitarless=write("guitarless.wav", mix - guitar) if has_guitar else None,
        guitar=write("guitar.wav", guitar) if has_guitar else None,
        rest=write("rest.wav", mix - vocals - rhythm) if rhythm is not None else None,
    )


def _energy(samples: Samples) -> float:
    return float(np.square(samples).mean())
