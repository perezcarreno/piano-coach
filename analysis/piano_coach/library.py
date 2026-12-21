"""The song library on disk: one folder per song with its audio, its chart and the user's corrections."""

import json
import shutil
import subprocess
from pathlib import Path

from piano_coach import pipeline
from piano_coach.pipeline import NOTE_NAMES
from piano_coach.transcribe import HIGHEST, LOWEST

SPEEDS = (50, 60, 70, 80, 90, 100)  # percent of full speed the player can ask for
HANDS = ("left", "right")


class UnknownSong(Exception):
    pass


def folder_of(song_id: str) -> Path:
    folder = pipeline.LIBRARY / song_id
    if song_id != pipeline.slugify(song_id) or not folder.is_dir():
        raise UnknownSong(song_id)
    return folder


def song_ids() -> list[str]:
    if not pipeline.LIBRARY.is_dir():
        return []
    return sorted(path.name for path in pipeline.LIBRARY.iterdir() if path.is_dir())


def summary(song_id: str) -> dict | None:
    """The few facts the library screen lists. None until the song has been analyzed."""
    chart_file = pipeline.LIBRARY / song_id / "song.json"
    if not chart_file.exists():
        return None
    chart = json.loads(chart_file.read_text())
    return {
        "id": song_id,
        "title": chart["title"],
        "duration": chart["duration"],
        "tempo": chart["tempo"],
        "notes": len(chart["notes"]),
        "edited": (pipeline.LIBRARY / song_id / "edits.json").exists(),
    }


def chart(song_id: str) -> dict:
    """The chart the player shows: the automatic one, with the user's corrected notes if there are any."""
    folder = folder_of(song_id)
    data = json.loads((folder / "song.json").read_text())
    data.pop("raw_notes", None)
    edits = folder / "edits.json"
    data["edited"] = edits.exists()
    if data["edited"]:
        data["notes"] = json.loads(edits.read_text())
    return data


def save_notes(song_id: str, notes: list[dict]) -> list[dict]:
    """Stores the user's corrected notes beside the automatic chart, which is left untouched."""
    folder = folder_of(song_id)
    cleaned = sorted((checked(note) for note in notes), key=lambda note: (note["t"], note["pitch"]))
    (folder / "edits.json").write_text(json.dumps(cleaned, indent=1))
    return cleaned


def checked(note: dict) -> dict:
    """A note rebuilt from the fields the user controls. The name follows from the pitch."""
    pitch, hand = int(note["pitch"]), note["hand"]
    if not LOWEST <= pitch <= HIGHEST:
        raise ValueError(f"No such key: pitch {pitch}")
    if hand not in HANDS:
        raise ValueError(f"No such hand: {hand}")
    start, length = float(note["t"]), float(note["d"])
    if start < 0 or length <= 0:
        raise ValueError(f"Bad timing: starts at {start}, lasts {length}")
    return {
        "t": round(start, 3),
        "d": round(length, 3),
        "pitch": pitch,
        "name": NOTE_NAMES[pitch % 12],
        "hand": hand,
        "velocity": max(1, min(127, int(note.get("velocity", 64)))),
    }


def discard_notes(song_id: str) -> None:
    (folder_of(song_id) / "edits.json").unlink(missing_ok=True)


def delete(song_id: str) -> None:
    shutil.rmtree(folder_of(song_id))


def audio(song_id: str, speed: int) -> Path:
    """The four-channel mix at this speed, slowed without changing pitch. Slowed copies are kept."""
    folder = folder_of(song_id)
    if speed not in SPEEDS:
        raise ValueError(f"Speed must be one of {SPEEDS}")
    if speed == 100:
        return folder / "stems.flac"
    slowed = folder / f"stems-{speed}.flac"
    if not slowed.exists():
        partial = folder / f"stems-{speed}.part.flac"
        subprocess.run(stretch_command(folder / "stems.flac", partial, speed), check=True)
        partial.rename(slowed)
    return slowed


def stretch_command(source: Path, target: Path, speed: int) -> list[str]:
    """Stretches all four channels together so the piano and the band stay lined up."""
    stretch = f"rubberband=tempo={speed / 100}:channels=together"
    return ["ffmpeg", "-v", "error", "-y", "-i", str(source), "-af", stretch, str(target)]
