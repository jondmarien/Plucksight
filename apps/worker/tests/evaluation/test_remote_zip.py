import io
import zipfile
from collections.abc import Iterator

import httpx
import pytest

from fretsight_worker.evaluation.remote_zip import open_remote

URL = "https://example.invalid/songs.zip"


def archive(files: dict[str, bytes]) -> bytes:
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as file:
        for name, content in files.items():
            file.writestr(name, content)
    return data.getvalue()


class Server:
    """Gives out parts of one file, and remembers how much it sent."""

    def __init__(self, data: bytes, *, ranges: bool = True) -> None:
        self.data, self.ranges = data, ranges
        self.sent = 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.method == "HEAD":
            return httpx.Response(200, headers={"content-length": str(len(self.data))})
        if not self.ranges:
            return httpx.Response(200, content=self.data)
        first, last = map(int, request.headers["range"].removeprefix("bytes=").split("-"))
        part = self.data[first : last + 1]
        self.sent += len(part)
        return httpx.Response(206, content=part)

    def client(self) -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(self))


def test_one_song_is_read_without_the_others() -> None:
    songs = {
        "a.wav": b"a" * 5_000_000,
        "b.wav": bytes(range(256)) * 5000,
        "c.wav": b"c" * 5_000_000,
    }
    server = Server(archive(songs))
    with server.client() as client, open_remote(client, URL) as remote:
        assert remote.namelist() == list(songs)
        assert remote.read("b.wav") == songs["b.wav"]
    assert server.sent < 5_000_000


def test_a_server_that_only_sends_whole_files_is_an_error() -> None:
    server = Server(archive({"a.wav": b"a"}), ranges=False)
    with server.client() as client, pytest.raises(RuntimeError, match="parts"):
        open_remote(client, URL)


def test_a_whole_file_is_refused_before_it_is_read() -> None:
    sent: list[bytes] = []

    def everything() -> Iterator[bytes]:
        for _ in range(100):
            sent.append(b"a" * 1000)
            yield sent[-1]

    def serve(request: httpx.Request) -> httpx.Response:
        if request.method == "HEAD":
            return httpx.Response(200, headers={"content-length": "100000"})
        return httpx.Response(200, content=everything())

    with (
        httpx.Client(transport=httpx.MockTransport(serve)) as client,
        pytest.raises(RuntimeError, match="parts"),
    ):
        open_remote(client, URL)
    assert not sent


def test_a_missing_file_is_an_error() -> None:
    with (
        httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(404))) as client,
        pytest.raises(httpx.HTTPStatusError),
    ):
        open_remote(client, URL)
