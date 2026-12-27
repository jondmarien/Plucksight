"""Takes single files out of a zip archive on a server, without fetching all of it."""

from __future__ import annotations

import io
import zipfile
from collections.abc import Buffer

import httpx

_AT_ONCE = 1 << 20


def open_remote(client: httpx.Client, url: str) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BufferedReader(_RemoteFile(client, url), _AT_ONCE))


class _RemoteFile(io.RawIOBase):
    def __init__(self, client: httpx.Client, url: str) -> None:
        reply = client.head(url)
        reply.raise_for_status()
        self._client = client
        self._url = url
        self._size = int(reply.headers["content-length"])
        self._at = 0

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self._at

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        start = {io.SEEK_SET: 0, io.SEEK_CUR: self._at, io.SEEK_END: self._size}[whence]
        self._at = max(0, start + offset)
        return self._at

    def readinto(self, buffer: Buffer) -> int:
        target = memoryview(buffer)
        end = min(self._at + len(target), self._size)
        if end <= self._at:
            return 0
        part = {"Range": f"bytes={self._at}-{end - 1}"}
        with self._client.stream("GET", self._url, headers=part) as reply:
            reply.raise_for_status()
            # Looked at before reading: the answer could be the whole archive, many gigabytes.
            if reply.status_code != httpx.codes.PARTIAL_CONTENT:
                raise RuntimeError(f"{self._url} does not give out parts of the file")
            content = reply.read()
        target[: len(content)] = content
        self._at += len(content)
        return len(content)
