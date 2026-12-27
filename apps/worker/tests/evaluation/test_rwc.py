"""The reader of `rwc`, with an invented song in the layout of the real files."""

import io
import tarfile
import wave
import zipfile
from pathlib import Path

import httpx
import pytest

from fretsight_worker.evaluation import rwc
from fretsight_worker.evaluation.excerpts import SECONDS

pretty_midi = pytest.importorskip("pretty_midi", reason="comes with the models")

SONG = "RWC_P001"
RATE = 100
"""Of the invented recording, which only needs to show where it was cut."""


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    """Two guitars from second 10 on, a bass, and drums that call themselves a guitar."""
    song = pretty_midi.PrettyMIDI()
    for program, name, pitch, late in (
        (27, "E.Guitar L", 60, 0.0),
        (29, "E.Guitar R", 60, 0.02),
        (33, "Bass", 36, 0.0),
        (25, "Perc 2", 80, 0.0),
    ):
        part = pretty_midi.Instrument(program, name=name)
        part.notes = [
            pretty_midi.Note(100, pitch, 10.5 + i + late, 10.9 + i + late) for i in range(40)
        ]
        song.instruments.append(part)
    drums = pretty_midi.Instrument(0, is_drum=True)
    drums.notes = [pretty_midi.Note(100, 38, 12, 12.1)]
    song.instruments.append(drums)

    labels = tmp_path / "labels" / "01_annotations_preprocessed"
    midi = labels / "MIDI_aligned" / "RWC-P" / f"{SONG}.mid"
    midi.parent.mkdir(parents=True)
    song.write(str(midi))
    write(labels / "beats" / "RWC-P" / f"{SONG}.csv", "t;beat\n9.5;1\n10.0;2\n10.5;3\n41.0;4\n")
    write(labels / "chords" / "RWC-P" / f"{SONG}.csv", "t_start;t_end;chord\n0;12;N\n12;99;A:min\n")
    write(
        tmp_path / "labels" / "metadata.csv",
        "RWCID;CollID;LiveInstruments\nRWC_P001;P;Gt, Bs\nRWC_P002;P;Bs\nRWC_J001;J;Gt\n",
    )
    return tmp_path


def test_only_popular_songs_with_a_real_guitar_are_used(folder: Path) -> None:
    assert rwc.songs(folder) == [SONG]


def test_a_song_is_read_in_the_time_of_its_excerpt(folder: Path) -> None:
    excerpt = rwc.load(folder, SONG)
    assert excerpt.guitars == 2
    assert [n.start for n in excerpt.notes[:2]] == pytest.approx([0.5, 1.5], abs=0.01)
    assert len(excerpt.notes) == SECONDS, "both guitars play the same part"
    assert {n.midi for n in excerpt.notes} == {60}
    assert {n.midi for n in excerpt.others} == {36}, "drums have no pitch"
    assert excerpt.beats == [0.0, 0.5]
    assert excerpt.chord_intervals == [(0, 2), (2, 30)]
    assert excerpt.chord_labels == ["N", "A:min"]
    assert excerpt.stem is None


def test_only_the_excerpt_of_a_recording_is_kept(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    song = io.BytesIO()
    with wave.open(song, "wb") as file:
        file.setparams((1, 1, RATE, 0, "NONE", ""))
        file.writeframes(bytes(i // RATE for i in range(60 * RATE)))
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as file:
        file.writestr(f"RWC-P/{SONG}.wav", song.getvalue())

    opened = []

    def open_remote(_: httpx.Client, url: str) -> zipfile.ZipFile:
        opened.append(url)
        return zipfile.ZipFile(archive)

    monkeypatch.setattr(rwc, "open_remote", open_remote)
    for _ in range(2):
        rwc.download(folder, [SONG])
    assert opened == [rwc.AUDIO_URL], "the second time everything is there"
    with wave.open(str(folder / "audio" / f"{SONG}.wav")) as file:
        frames = file.readframes(file.getnframes())
    assert (frames[0], frames[-1], len(frames)) == (10, 39, SECONDS * RATE)


def test_only_the_labels_of_the_popular_songs_are_unpacked(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = io.BytesIO()
    names = ["metadata.csv", "01/beats/RWC-P/a.csv", "01/beats/RWC-J/b.csv", "README.md"]
    with tarfile.open(fileobj=data, mode="w:gz") as archive:
        for name in names:
            archive.addfile(tarfile.TarInfo(f"rwc-annotations-0a1a6c3/{name}"))

    def get(url: str, **_: object) -> httpx.Response:
        return httpx.Response(200, content=data.getvalue(), request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", get)
    rwc.download_labels(tmp_path)
    labels = tmp_path / "labels"
    unpacked = [p.relative_to(labels).as_posix() for p in labels.rglob("*") if p.is_file()]
    assert sorted(unpacked) == ["01/beats/RWC-P/a.csv", "metadata.csv"]


def test_labels_that_were_half_unpacked_are_fetched_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w") as archive:
        for name in ("metadata.csv", "01/beats/RWC-P/a.csv"):
            file = tarfile.TarInfo(f"rwc-annotations-0a1a6c3/{name}")
            file.size = 2000
            archive.addfile(file, io.BytesIO(b"a" * 2000))
    whole = data.getvalue()
    answers = [whole[:4000], whole]

    def get(url: str, **_: object) -> httpx.Response:
        return httpx.Response(200, content=answers.pop(0), request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", get)
    with pytest.raises(tarfile.ReadError):
        rwc.download_labels(tmp_path)
    rwc.download_labels(tmp_path)
    assert (tmp_path / "labels" / "01/beats/RWC-P/a.csv").stat().st_size == 2000
