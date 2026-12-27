"""The real analysis: runs the chosen models in order and puts their results together."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from pathlib import Path

from fretsight_worker.assemble import StageLog, assemble
from fretsight_worker.contracts import Interpretation, InterpretRequest, SongAnalysis
from fretsight_worker.interpreter import (
    ApiInterpreter,
    gather_evidence,
    strongest,
)
from fretsight_worker.job import Job
from fretsight_worker.media import is_silent
from fretsight_worker.music.for_guitar import coverage, hardly_plays, into_reach
from fretsight_worker.music.interpretation import sure_notes
from fretsight_worker.music.score import build_score
from fretsight_worker.rearrange import run_rearrange
from fretsight_worker.types import (
    Audio,
    BeatGrid,
    Interpreter,
    JobCancelled,
    RawNote,
    RawSection,
    Report,
    StageError,
    Stages,
    Stems,
)

log = logging.getLogger(__name__)

_NO_GUITAR_STEM = (
    "The guitar was not separated from the other instruments, so the tab may contain their notes."
)
_NO_SECTION_NAMES = (
    "Verses and choruses were not found by their sound, so the parts have letters. The log of the "
    "worker says why."
)
_NOT_INTERPRETED = "Plucky did not check this song, so it may contain more wrong notes and chords."


def ask_api(job: Job) -> Interpreter:
    return ApiInterpreter(job.client, job.lease, job.check)


class AnalysisPipeline:
    def __init__(
        self,
        stages: Stages,
        *,
        ytdlp_enabled: bool,
        browser: str | None = None,
        interpreter: Callable[[Job], Interpreter] = ask_api,
    ) -> None:
        self._stages = stages
        self._ytdlp_enabled = ytdlp_enabled
        self._browser = browser
        self._interpreter = interpreter

    def run(self, job: Job) -> SongAnalysis | None:
        if job.lease.kind == "rearrange":
            return run_rearrange(job)
        records = StageLog()
        audio = job.ingest(
            job.stage("ingest"), ytdlp_enabled=self._ytdlp_enabled, browser=self._browser
        )
        # Before separating, which takes minutes.
        if job.lease.kind == "analyze" and is_silent(audio.path):
            raise StageError("no_audio", "This recording is silent.")
        stems = self._separate(job, audio, records)
        song = None
        with job.encoding(_tracks(audio, stems)) as publish:
            if job.lease.kind == "analyze":
                song = self._analyze(job, audio, stems, records)
            publish(job.stage("finish"))
        return song

    def _separate(self, job: Job, audio: Audio, records: StageLog) -> Stems:
        separator = self._stages.separator
        report = job.stage("separate")
        folder = job.folder / "stems"
        folder.mkdir()
        with records.timed("separate", separator):
            return separator.separate(audio, folder, report)

    def _analyze(self, job: Job, audio: Audio, stems: Stems, records: StageLog) -> SongAnalysis:
        stages = self._stages
        report = job.stage("beats")
        with records.timed("beats", stages.beats):
            grid = stages.beats.track(audio, report)
        report = job.stage("chords")
        with records.timed("chords", stages.chords):
            chords = stages.chords.detect(audio, stems, report)
        report = job.stage("notes")
        with records.timed("notes", stages.notes):
            notes, for_guitar = self._notes(audio, stems, grid, report)

        # The interpretation points at notes by index, so it always goes with this exact list.
        evidence = gather_evidence(grid, chords, notes, audio.duration_ms)
        interpretation = self._interpret(job, evidence, records)
        if interpretation is None:
            records.warn(_NOT_INTERPRETED)
            notes = sure_notes(notes)
        sections = []
        if not (interpretation and interpretation.sections):
            sections = self._name_sections(job, audio, records)

        job.stage("arrange")
        with records.timed("arrange"):
            score = build_score(
                grid,
                chords,
                notes,
                audio.duration_ms,
                interpretation=interpretation,
                for_guitar=for_guitar,
                sections=sections,
            )
        if stems.guitar is None and not for_guitar:
            records.warn(_NO_GUITAR_STEM)
        return assemble(job.lease, audio.duration_ms, score, records)

    def _notes(
        self, audio: Audio, stems: Stems, grid: BeatGrid, report: Report
    ) -> tuple[list[RawNote], bool]:
        """The notes of the guitar. If it hardly plays, those of the other instruments or of the
        singer, and True: they make a new part for the guitar."""

        def hear(path: Path, report: Report) -> list[RawNote]:
            sound = Audio(path, audio.duration_ms)
            return strongest(self._stages.notes.transcribe(sound, report))

        def once_more(_: float) -> None:
            report(1.0)

        if not stems.band:
            return hear(stems.guitar or audio.path, report), False
        guitar = hear(stems.guitar, report) if stems.guitar else []
        if not hardly_plays(guitar, grid, audio.duration_ms):
            return guitar, False
        parts = [hear(stems.band, once_more if stems.guitar else report)]
        if stems.vocals and hardly_plays(parts[0], grid, audio.duration_ms):
            parts.append(hear(stems.vocals, once_more))
        best = max(parts, key=lambda notes: coverage(notes, grid, audio.duration_ms))
        if not hardly_plays(best, grid, audio.duration_ms):
            # Now, so that Plucky judges the tuning by the pitches that will be written.
            return into_reach(best), True
        return (guitar if stems.guitar else hear(audio.path, once_more)), False

    def _name_sections(self, job: Job, audio: Audio, records: StageLog) -> list[RawSection]:
        """Better with it, fine without it, like the interpretation."""
        namer = self._stages.sections
        if namer is None:
            return []
        try:
            with records.timed("sections", namer):
                return namer.find(audio, job.stage("review"))
        except JobCancelled:
            raise
        except Exception:
            log.exception("the parts were not named")
            records.warn(_NO_SECTION_NAMES)
            return []

    def _interpret(
        self, job: Job, evidence: InterpretRequest | None, records: StageLog
    ) -> Interpretation | None:
        """Better with it, fine without it: no failure here may cost the user the song."""
        job.stage("review")
        if evidence is None:
            return None
        started = time.monotonic()
        interpreter = self._interpreter(job)
        try:
            interpretation = interpreter.interpret(evidence)
        except JobCancelled:
            raise
        except Exception:
            log.exception("the interpreter failed")
            return None
        if interpretation:
            records.record("interpret", started, interpreter)
        return interpretation


def _tracks(audio: Audio, stems: Stems) -> dict[str, Path]:
    optional = {
        "instrumental": stems.instrumental,
        "guitarless": stems.guitarless,
        "guitar": stems.guitar,
    }
    return {"original": audio.path} | {kind: path for kind, path in optional.items() if path}
