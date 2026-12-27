"""Our SongFormer against the numbers of the original one. Run with `uv run pytest -m ml`.

Only where the weights are already: 2.8 GB are too much to download for a test. The numbers are from
the code of its authors (Hugging Face, revision a75880e), with PyTorch 2.7.1.
"""

# ruff: noqa: PLC0415 - these packages are missing unless the models extra is installed

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

from fretsight_worker.models.song_former import MODEL_RATE, NAMES, WEIGHTS, load_song_former

pytestmark = pytest.mark.ml

BORDERS = [1, 39, 2, 3, 1, 2, 1, 1, 2, 2, 14, 4]
"""Every 30th frame, in thousandths."""
CLASSES = [145, 342, 222, 16, 237, 24, 1, 12]
"""The mean of each class over the whole, in thousandths."""


def tune() -> np.ndarray:
    """40 seconds: four chords as plain tones, and after half of it an octave higher with a beat."""
    at = np.arange(40 * MODEL_RATE) / MODEL_RATE
    roots = np.array([220.0, 174.61, 261.63, 196.0])[(at // 2).astype(int) % 4]
    late = at >= 20
    phase = np.cumsum(2 * np.pi * roots * np.where(late, 2, 1) / MODEL_RATE)
    sound = 0.2 * sum(np.sin(phase * step) / step for step in (1, 1.26, 1.5, 3))
    click = np.sin(2 * np.pi * 1500 * at) * np.exp(-60 * (at % 0.5)) * late
    return (sound + 0.2 * click).astype(np.float32)


def test_it_hears_what_the_original_hears() -> None:
    import torch

    if not (Path(torch.hub.get_dir()) / "checkpoints" / WEIGHTS.name).is_file():
        pytest.skip("the weights are not on this computer")
    seen: list[float] = []
    borders, classes = load_song_former().hear(tune(), seen.append)
    assert classes.shape == (len(borders), len(NAMES))
    # Some processors calculate with 16 bits, which moves the numbers a little.
    np.testing.assert_allclose(borders[::30] * 1000, BORDERS, atol=30)
    np.testing.assert_allclose(classes.mean(axis=0) * 1000, CLASSES, atol=30)
    assert seen == sorted(seen)
    assert seen[-1] <= 1
