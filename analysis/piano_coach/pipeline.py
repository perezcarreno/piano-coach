"""Analyzes one song: separates the stems, transcribes the piano and writes everything the app needs.

Usage: uv run python -m piano_coach.pipeline "../songs/My Song.mp3"
"""

import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

from piano_coach.cleanup import Grid, build_grid, clean
from piano_coach.hands import assign_hands
from piano_coach.progress import BEAT, HANDS, MIXING, NOTES, READING, SECTIONS, SEPARATING, Progress, load_paces, save_paces
from piano_coach.structure import find_sections
from piano_coach.transcribe import Note, transcribe

ROOT = Path(__file__).resolve().parents[2]
LIBRARY = ROOT / "library"
PACES = "timings.json"  # in the library: how fast this computer got through each step of earlier songs
MODEL = "htdemucs_6s"  # the Demucs model that gives the piano a stem of its own
DEVICES = ("mps", "cpu")
STEMS = ("bass", "drums", "guitar", "other", "piano", "vocals")
KEPT = ("piano.wav", "drums.wav", "stems.flac")  # enough to transcribe again without separating again
SR = 22050  # for beat tracking
FEWEST_BEATS = 8  # with fewer than this the drums are missing, and the whole song is tracked instead
FALLBACK_BEAT_SECONDS = 0.5  # 120 beats a minute, for a recording with no pulse to follow
NOTE_NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
SEPARATION = (READING, SEPARATING, MIXING)
DETECTION = (NOTES, BEAT, HANDS, SECTIONS)
PERCENT = re.compile(rb"(\d+)%\|")  # how Demucs prints how far it is

Heard = Callable[[float], None]


def analyze(song: Path, title: str | None = None, progress: Progress | None = None) -> Path:
    progress = progress or Progress(announce=print)
    folder = LIBRARY / slugify(song.stem)
    folder.mkdir(parents=True, exist_ok=True)
    separated = all((folder / name).exists() for name in KEPT)
    progress.plan(DETECTION if separated else SEPARATION + DETECTION, load_paces(LIBRARY / PACES))
    if not separated:
        separate(song, folder, progress)
    duration = sf.info(folder / "piano.wav").duration
    progress.song_lasts(duration)
    progress.start(NOTES)
    raw = transcribe(folder / "piano.wav", progress.part)
    progress.start(BEAT)
    beats = find_beats(folder / "drums.wav", folder / "stems.flac", duration)
    grid = build_grid(beats, duration, [note.start for note in raw] or beats)
    progress.start(HANDS)
    chart = build_chart(title or song.stem, raw, clean(raw), grid, duration)
    progress.start(SECTIONS)
    chart["sections"] = find_sections(folder / "stems.flac", chart["beats"], duration)
    (folder / "song.json").write_text(json.dumps(chart, indent=1))
    save_paces(LIBRARY / PACES, progress.finish())
    return folder


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "song"


def separate(song: Path, folder: Path, progress: Progress) -> None:
    progress.start(READING)
    with tempfile.TemporaryDirectory() as work:
        source = Path(work) / "source.wav"
        decode(song, source)
        progress.song_lasts(sf.info(source).duration)
        progress.start(SEPARATING)
        run_demucs(source, work, progress.part)
        progress.start(MIXING)
        stems = Path(work) / MODEL / source.stem
        write_mix(stems, folder / "stems.flac")
        for name in ("piano.wav", "drums.wav"):
            shutil.move(stems / name, folder / name)


def decode(song: Path, source: Path) -> None:
    """Decodes the song to WAV once, so the stems and anything played later share one timeline."""
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(song), "-ar", "44100", "-ac", "2", str(source)],
        check=True,
    )


def run_demucs(source: Path, out: str, heard: Heard = lambda share: None) -> None:
    """Separates on the Apple GPU, or on the CPU when the GPU run fails. `heard` is told how far it is."""
    for device in DEVICES:
        command = [sys.executable, "-m", "demucs", "-n", MODEL, "-d", device, "-o", out, str(source)]
        with subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE) as run:
            heard(0.0)
            printed = b""
            while chunk := run.stderr.read1(4096):
                printed = printed[-16:] + chunk  # a number can be cut in two between chunks
                share = last_share(printed)
                if share is not None:
                    heard(share)
        if run.returncode == 0:
            return
    raise RuntimeError(f"Stem separation failed for {source}")


def last_share(printed: bytes) -> float | None:
    """How far Demucs says it is, from 0 to 1, in a piece of its progress bar. None when the piece has no number."""
    found = PERCENT.findall(printed)
    return min(int(found[-1]), 100) / 100 if found else None


def write_mix(stems: Path, target: Path) -> None:
    """One four-channel file the player mixes live: the band without piano (left, right), then the piano."""
    audio = {stem: sf.read(stems / f"{stem}.wav", always_2d=True)[0] for stem in STEMS}
    rate = sf.info(stems / "piano.wav").samplerate
    backing = sum(audio[stem] for stem in STEMS if stem != "piano")
    sf.write(target, np.hstack([backing, audio["piano"]]), rate)


def find_beats(drums: Path, mix: Path, duration: float) -> list[float]:
    """Beats from the drums. A song without drums is tracked whole, and one with no pulse gets an even beat."""
    beats = track_beats(drums)
    if len(beats) < FEWEST_BEATS:
        beats = track_beats(mix)
    if len(beats) < FEWEST_BEATS:
        beats = [float(t) for t in np.arange(0.0, duration, FALLBACK_BEAT_SECONDS)]
    return beats


def track_beats(recording: Path) -> list[float]:
    audio, _ = librosa.load(recording, sr=SR, mono=True)
    _, frames = librosa.beat.beat_track(y=audio, sr=SR)
    return [float(t) for t in librosa.frames_to_time(frames, sr=SR)]


def build_chart(title: str, raw: list[Note], notes: list[Note], grid: Grid, duration: float) -> dict:
    """notes is what the player shows. raw is the transcription before cleanup, kept for comparison."""
    beats = [round(float(t), 3) for t in grid.beats if 0 <= t <= duration]
    return {
        "title": title,
        "duration": round(duration, 3),
        "tempo": round(60 / (grid.step * grid.division), 1),
        "beats": beats,
        "division": grid.division,
        "notes": place(notes),
        "raw_notes": place(raw),
    }


def place(notes: list[Note]) -> list[dict]:
    return [
        {
            "t": round(note.start, 3),
            "d": round(note.duration, 3),
            "pitch": note.pitch,
            "name": NOTE_NAMES[note.pitch % 12],
            "hand": hand,
            "velocity": note.velocity,
        }
        for note, hand in zip(notes, assign_hands(notes))
    ]


if __name__ == "__main__":
    print(analyze(Path(sys.argv[1])))
