import json
from pathlib import Path
from typing import Any

import pytest
from support.jobs import make_lease

from fretsight_worker import youtube
from fretsight_worker.contracts import SongFacts
from fretsight_worker.job import Job
from fretsight_worker.process import run
from fretsight_worker.types import StageError

VIDEO = "aaaaaaaaaaa"
SAID = {
    "track": "Lantern Road",
    "artists": ["The Porch Swings", "June"],
    "album": "Late Summer",
    "release_year": 2004,
}
FACTS = SongFacts(
    title="Lantern Road", artist="The Porch Swings, June", album="Late Summer", year=2004
)


def said(folder: Path, value: object) -> SongFacts | None:
    text = value if isinstance(value, str) else json.dumps(value)
    (folder / "facts.json").write_text(text, encoding="utf-8")
    return youtube.read_facts(folder)


def test_ytdlp_writes_what_we_read(tmp_path: Path) -> None:
    """The real yt-dlp with our real options, on an invented video and without a connection."""
    pytest.importorskip("yt_dlp")
    video = SAID | {
        "id": VIDEO,
        "title": "Lantern Road",
        "duration": 200,
        "extractor": "youtube",
        "extractor_key": "Youtube",
        "webpage_url": f"https://www.youtube.com/watch?v={VIDEO}",
        "formats": [
            {
                "format_id": "a",
                "url": "https://127.0.0.1:9/none",
                "protocol": "https",
                "ext": "webm",
                "vcodec": "none",
                "acodec": "opus",
            }
        ],
    }
    info = tmp_path / "video.json"
    info.write_text(json.dumps(video), encoding="utf-8")
    command = youtube.build_command(VIDEO, 900_000)
    offline = [*command[: command.index("--")], "--simulate", "--load-info-json", str(info)]
    result = run(offline, timeout=60, cwd=tmp_path)
    assert result.returncode == 0, result.stderr
    assert youtube.read_facts(tmp_path) == FACTS


def test_a_video_that_says_nothing(tmp_path: Path) -> None:
    assert youtube.read_facts(tmp_path) is None
    assert said(tmp_path, {}) is None
    assert said(tmp_path, {"release_year": 2004}) is None


@pytest.mark.parametrize("value", ["", "NA", "[1]", "{", '"text"', "[" * 60_000, "{}" * 40_000])
def test_nonsense_never_fails_the_song(tmp_path: Path, value: str) -> None:
    assert said(tmp_path, value) is None


def test_odd_values_are_left_out(tmp_path: Path) -> None:
    odd = {"track": " Lantern \ud83d Road ", "artists": [3, "", "June"], "album": 7}
    facts = said(tmp_path, odd | {"release_year": True})
    assert facts == SongFacts(title="Lantern  Road", artist="June", album=None, year=None)
    long = said(tmp_path, {"track": "\N{GUITAR}" * 5_000, "release_year": 99_999})
    assert long is not None
    assert long.title is not None
    # Two units each for the API, which allows 1000.
    assert len(long.title.encode("utf-16-le")) // 2 <= 1000
    assert long.year is None


def test_a_job_keeps_them_for_the_end(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def download(_: str, folder: Path, **__: object) -> Path:
        said(folder, SAID)
        return folder / "source.webm"

    class Broken:
        def normalize(self, *_: object, **__: object) -> None:
            raise StageError("bad_audio", "stop here")

    monkeypatch.setattr(youtube, "download", download)
    unused: Any = None
    media: Any = Broken()
    lease = make_lease(source={"type": "youtube", "videoId": VIDEO})
    job = Job(lease, tmp_path, unused, unused, media)
    with pytest.raises(StageError):
        job.ingest(lambda _: None, ytdlp_enabled=True)
    assert job.facts == FACTS
