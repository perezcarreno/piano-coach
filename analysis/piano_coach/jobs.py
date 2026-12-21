"""Runs song analysis in the background, one song at a time, and remembers how far each one is."""

import queue
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

Analyzer = Callable[[Path, str, Callable[[str], None]], object]


@dataclass
class Job:
    song_id: str
    title: str
    state: str = "queued"  # queued, working, failed
    stage: str = "Waiting for its turn"
    error: str = ""

    def public(self) -> dict:
        return {
            "id": self.song_id,
            "title": self.title,
            "state": self.state,
            "stage": self.stage,
            "error": self.error,
        }


class Analysis:
    """A queue with one worker. Analysis uses the whole machine, so songs take turns."""

    def __init__(self, analyzer: Analyzer):
        self._analyzer = analyzer
        self._jobs: dict[str, Job] = {}
        self._waiting: queue.Queue[tuple[Job, Path]] = queue.Queue()
        self._lock = threading.Lock()
        threading.Thread(target=self._work, daemon=True).start()

    def add(self, song_id: str, title: str, song: Path) -> Job:
        with self._lock:
            running = self._jobs.get(song_id)
            if running and running.state != "failed":
                return running
            job = self._jobs[song_id] = Job(song_id, title)
        self._waiting.put((job, song))
        return job

    def unfinished(self) -> list[dict]:
        with self._lock:
            return [job.public() for job in self._jobs.values()]

    def forget(self, song_id: str) -> bool:
        """Drops a song from the list. True if it was there."""
        with self._lock:
            return self._jobs.pop(song_id, None) is not None

    def busy_with(self, song_id: str) -> bool:
        with self._lock:
            job = self._jobs.get(song_id)
            return job is not None and job.state != "failed"

    def wait(self) -> None:
        self._waiting.join()

    def _work(self) -> None:
        while True:
            job, song = self._waiting.get()
            job.state = "working"
            try:
                self._analyzer(song, job.title, lambda stage: setattr(job, "stage", stage))
                self.forget(job.song_id)
            except Exception as problem:  # the worker must survive any one song failing
                job.state, job.error = "failed", str(problem) or type(problem).__name__
            finally:
                self._waiting.task_done()
