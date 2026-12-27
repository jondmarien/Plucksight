"""Names what a model heard after the code that heard it, so a change never gets old answers."""

from __future__ import annotations

import hashlib
import re
from importlib.util import find_spec
from pathlib import Path
from typing import Protocol

_IMPORT = re.compile(r"^from (fretsight_worker\.models\.\w+) import ", re.MULTILINE)


class Stage(Protocol):
    name: str
    version: str


def made_by(*stages: Stage) -> str:
    """Eight characters for the versions and the code of these stages.

    The code is their module and what it imports from `models`. So a new comment counts as a
    change too, which costs time but never a wrong score. Other versions of PyTorch do not count.
    """
    digest = hashlib.sha256()
    for stage in stages:
        digest.update(f"{stage.name} {stage.version}\n".encode())
        for source in _sources(type(stage).__module__):
            digest.update(source.encode())
    return digest.hexdigest()[:8]


def _sources(module: str) -> list[str]:
    found: dict[str, str] = {}
    waiting = [module]
    while waiting:
        name = waiting.pop()
        spec = find_spec(name)
        if name in found or spec is None or spec.origin is None:
            continue
        found[name] = Path(spec.origin).read_text(encoding="utf-8")
        waiting += _IMPORT.findall(found[name])
    return [found[name] for name in sorted(found)]
