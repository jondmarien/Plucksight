"""The reader of `aam`, with an invented song in the layout of the real files."""

import io
import zipfile
from pathlib import Path

import httpx
import numpy as np
import pytest

from fretsight_worker.evaluation import aam
from fretsight_worker.evaluation.guitarset import LabelledNote

SEGMENTS = """@RELATION 'Segment information'
@ATTRIBUTE 'Start time in seconds' NUMERIC
@DATA
0.0,'A',120,'Cmaj','[ElectricGuitarClean,ElectricBass]','[ChordPads,BassLine]'
4.0,'B',120,'Cmaj','[{guitar},Piano,ElectricBass,Drums]','[ChordPads,BassLine]'
40.0,'end',0,'','[]','[]'
"""
BEATS = """@ATTRIBUTE 'Chord name' STRING

0.0,1,1,'Cmaj'
4.0,2,1,'F#min'
5.0,2,2,'F#min'
6.0,3,1,'unknown'
8.0,3,2,'Cmaj'
"""
ONSETS = """@ATTRIBUTE 'Onset time in seconds' NUMERIC
@ATTRIBUTE 'Onset events of Drums' STRING
@ATTRIBUTE 'Onset events of ElectricBass' STRING
@ATTRIBUTE 'Onset events of ElectricGuitarClean' STRING
@DATA
3.0,'[]','[]','[+48]'
4.0,'[+36]','[+40]','[+60,+64]'
5.0,'[]','[40]','[60,+64]'
6.0,'[]','[]','[60]'
7.0,'[]','[]','[]'
"""


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    labels = tmp_path / "labels"
    labels.mkdir()
    for song, guitar in (("0001", "ElectricGuitarClean"), ("0002", "Flute")):
        for kind, text in (
            ("segments", SEGMENTS.replace("{guitar}", guitar)),
            ("beatinfo", BEATS),
            ("onsets", ONSETS),
        ):
            (labels / f"{song}_{kind}.arff").write_text(text, encoding="utf-8")
    return tmp_path


def test_only_songs_where_a_guitar_plays_with_a_band_are_used(folder: Path) -> None:
    assert aam.songs(folder) == ["0001"]


def test_a_song_is_read_from_where_the_whole_band_plays(folder: Path) -> None:
    excerpt = aam.load(folder, "0001")
    assert excerpt.notes == [
        LabelledNote(0, 3, 60, 0),
        LabelledNote(0, 1, 64, 0),
        LabelledNote(1, 2, 64, 0),  # Struck again while it rang.
    ]
    assert excerpt.others == [LabelledNote(0, 2, 40, 0)], "drums have no pitch"
    assert excerpt.beats == [0, 1, 2, 4]
    assert excerpt.chord_intervals == [(0, 1), (1, 2), (2, 4)]
    assert excerpt.chord_labels == ["F#:min", "F#:min", "N"]
    assert excerpt.guitars == 1
    assert excerpt.stem == folder / "audio" / "0001_guitar.wav"


def test_a_bar_that_two_parts_write_down_counts_once(folder: Path) -> None:
    # As in song 0936: the first part goes on for a bar that the second one starts with.
    rows = "\n6.000001,1,1,'Amin'\n8.000001,1,2,'Amin'\n10.0,2,1,'Cmaj'\n"
    beats = folder / "labels" / "0001_beatinfo.arff"
    beats.write_text(BEATS.rstrip() + rows, encoding="utf-8")
    excerpt = aam.load(folder, "0001")
    assert excerpt.beats == pytest.approx([0, 1, 2, 4, 6])
    assert excerpt.chord_labels == ["F#:min", "F#:min", "A:min", "A:min"]


def test_the_guitars_are_mixed_and_cut(folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    soundfile = pytest.importorskip("soundfile", reason="comes with the models")
    rate = 8000

    def flac(level: float) -> bytes:
        """Silent until the excerpt starts, and shorter than it."""
        sound = np.repeat([0, level], [4 * rate, 6 * rate])
        data = io.BytesIO()
        soundfile.write(data, sound, rate, format="FLAC")
        return data.getvalue()

    archives = {"audio-mixes": io.BytesIO(), "audio-multitracks": io.BytesIO()}
    with zipfile.ZipFile(archives["audio-mixes"], "w") as file:
        file.writestr("0001_mix.flac", flac(0.5))
    with zipfile.ZipFile(archives["audio-multitracks"], "w") as file:
        file.writestr("0001_ElectricGuitarClean.flac", flac(0.25))
        file.writestr("0001_AcousticGuitar.flac", flac(0.125))
        file.writestr("0001_Piano.flac", flac(0.1))

    def open_remote(_: object, url: str) -> zipfile.ZipFile:
        return zipfile.ZipFile(next(data for name, data in archives.items() if name in url))

    monkeypatch.setattr(aam, "open_remote", open_remote)
    aam.download(folder, ["0001"])
    excerpt = aam.load(folder, "0001")
    for path, level in ((excerpt.audio, 0.5), (excerpt.stem, 0.375)):
        sound, found_rate = soundfile.read(path)
        assert (len(sound), found_rate) == (30 * rate, rate)
        assert sound[0] == pytest.approx(level, abs=1e-3)
        assert sound[-1] == pytest.approx(0, abs=1e-3)


def test_labels_that_were_half_unpacked_are_fetched_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        archive.writestr("0001_segments.arff", "first")
        archive.writestr("0001_beatinfo.arff", "second")
    whole = data.getvalue()
    answers = [whole.replace(b"second", b"broken", 1), whole]

    def get(url: str, **_: object) -> httpx.Response:
        return httpx.Response(200, content=answers.pop(0), request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", get)
    with pytest.raises(zipfile.BadZipFile):
        aam.download_labels(tmp_path)
    aam.download_labels(tmp_path)
    assert (tmp_path / "labels" / "0001_beatinfo.arff").read_text() == "second"
