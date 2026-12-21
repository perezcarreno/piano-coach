"""Turns a separated piano recording into a list of notes with start time, length, pitch and loudness."""

import math
from collections.abc import Callable
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

LOWEST, HIGHEST = 21, 108  # A0 to C8, the 88 keys
DEVICES = ("mps", "cpu")
WEIGHTS = "2.0"  # the Transkun model that ships inside its package


@dataclass
class Note:
    start: float
    duration: float
    pitch: int  # MIDI number
    velocity: int = 64  # how hard the key was struck, 1 to 127

    @property
    def end(self) -> float:
        return self.start + self.duration


def transcribe(piano: Path, heard: Callable[[float], None] = lambda share: None) -> list[Note]:
    """Every key press heard in the recording, in time order. `heard` is told how far through it the model is."""
    audio, rate = sf.read(piano, always_2d=True, dtype="float32")
    return notes_from(_heard(audio, rate, heard))


def notes_from(events: list) -> list[Note]:
    """Notes for the model's events. It also reports pedal moves, as pitches no key has, which are left out."""
    notes = [
        Note(float(event.start), float(event.end) - float(event.start), int(event.pitch), int(event.velocity))
        for event in events
        if LOWEST <= event.pitch <= HIGHEST and event.end > event.start
    ]
    return sorted(notes, key=lambda note: (note.start, note.pitch))


def _heard(audio: np.ndarray, rate: int, heard: Callable[[float], None]) -> list:
    """Runs the model on the Apple GPU, or on the CPU when the GPU run fails."""
    import torch

    problem: Exception | None = None
    for device in DEVICES:
        try:
            model = _model(device)
            if rate != model.fs:
                audio, rate = librosa.resample(audio, orig_sr=rate, target_sr=model.fs, axis=0), model.fs
            with torch.no_grad(), _counted(model, len(audio) / rate, heard):
                return model.transcribe(torch.from_numpy(audio).to(device), discardSecondHalf=False)
        except Exception as failure:  # an unsupported GPU operation must not stop the song
            problem = failure
    raise RuntimeError(f"Note detection failed: {problem}")


@contextmanager
def _counted(model, seconds: float, heard: Callable[[float], None]):
    """While this is open, `heard` is told how far the model is. It works through the recording a stretch at a time."""
    stretches = max(1, math.ceil(seconds / model.segmentHopSizeInSecond) + 1)
    done = 0
    stretch = model.transcribeFrames

    def count(*args, **kwargs):
        nonlocal done
        heard(min(done / stretches, 1.0))
        done += 1
        return stretch(*args, **kwargs)

    heard(0.0)
    model.transcribeFrames = count
    try:
        yield
    finally:
        del model.transcribeFrames  # back to the model's own


@lru_cache(maxsize=1)
def _model(device: str):
    import moduleconf
    import torch

    pretrained = resources.files("transkun") / "pretrained"
    setup = moduleconf.parseFromFile(str(pretrained / f"{WEIGHTS}.conf"))["Model"]
    saved = torch.load(str(pretrained / f"{WEIGHTS}.pt"), map_location=device)
    model = setup.module.TransKun(conf=setup.config).to(device)
    model.load_state_dict(saved.get("best_state_dict") or saved["state_dict"], strict=False)
    return model.eval()
