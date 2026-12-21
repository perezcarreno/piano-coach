"""Light cleanup of the raw transcription: fits a beat grid and removes only what is clearly noise.

Timing is left as played. What goes: short, faint blips that are another instrument leaking into
the piano recording, and one key press that was reported twice.
"""

from dataclasses import dataclass, replace

import numpy as np

from piano_coach.transcribe import Note

ON_GRID = 0.3  # how far, in grid steps, a start may sit from a slot and still count as on it
SAME_STRIKE = 0.03  # seconds between two starts of one key that are still one key press
BLIP_SECONDS = 0.06  # a blip is shorter than this
BLIP_VELOCITY = 24  # and struck more softly than this, out of 127
DIVISIONS = (4, 3)  # sixteenth notes, or triplets for shuffle feels
TRIPLET_ADVANTAGE = 0.85
STEADY_SHARE = 0.75  # share of tracked beats that must follow one even pulse to use it for the whole song
PULSE_SPAN = 16  # beats apart used for the first tempo estimate
PULSE_ROUNDS = 4


@dataclass
class Grid:
    times: np.ndarray
    division: int  # slots per beat

    @property
    def step(self) -> float:
        return float(np.median(np.diff(self.times)))

    @property
    def beats(self) -> np.ndarray:
        return self.times[:: self.division]

    def nearest(self, seconds: float) -> tuple[int, float]:
        """Slot index and how many seconds after the slot this moment is (negative if before)."""
        slot = int(np.argmin(np.abs(self.times - seconds)))
        return slot, seconds - float(self.times[slot])

    def misfit(self, onsets: list[float]) -> float:
        """Average distance of the onsets from their slots, in steps. Random onsets score 0.25."""
        return float(np.mean([abs(self.nearest(t)[1]) for t in onsets])) / self.step


def build_grid(beats: list[float], duration: float, onsets: list[float]) -> Grid:
    """Fits a grid to the tracked beats and picks sixteenths or triplets, whichever the notes follow."""
    steady = steady_beats(np.asarray(beats), duration)
    grids = [align(Grid(subdivide(steady, division), division), onsets) for division in DIVISIONS]
    straight, triplet = grids
    if triplet.misfit(onsets) < TRIPLET_ADVANTAGE * straight.misfit(onsets):
        return triplet
    return straight


def steady_beats(beats: np.ndarray, duration: float) -> np.ndarray:
    """Evens out the tracked beats and extends them to cover the whole song.

    A song recorded to a click fits a straight line, which removes the tracker's jitter.
    A song whose tempo drifts keeps its tracked beats.
    """
    interval, first, steady_share = fit_pulse(beats)
    if steady_share >= STEADY_SHARE:
        return first + interval * np.arange(np.floor(-first / interval), (duration - first) / interval + 1)
    before = np.arange(beats[0] - interval, -interval, -interval)[::-1]
    after = np.arange(beats[-1] + interval, duration + interval, interval)
    return np.concatenate([before, beats, after])


def fit_pulse(beats: np.ndarray) -> tuple[float, float, float]:
    """Beat length, time of a beat, and the share of tracked beats that follow that even pulse.

    The tracker slips where the drums drop out, so the fit only trusts beats that agree with it.
    """
    span = min(PULSE_SPAN, len(beats) - 1)
    interval = float(np.median((beats[span:] - beats[:-span]) / span))
    first = float(beats[len(beats) // 2])
    for _ in range(PULSE_ROUNDS):
        number = np.rint((beats - first) / interval)
        agrees = np.abs(beats - (first + interval * number)) < interval / 8
        if agrees.sum() < 2:
            return interval, first, 0.0
        interval, first = (float(value) for value in np.polyfit(number[agrees], beats[agrees], 1))
    return interval, first, float(agrees.mean())


def subdivide(beats: np.ndarray, division: int) -> np.ndarray:
    parts = [start + (end - start) * np.arange(division) / division for start, end in zip(beats, beats[1:])]
    return np.concatenate(parts + [beats[-1:]])


def align(grid: Grid, onsets: list[float]) -> Grid:
    """Shifts the grid so the notes that are near a slot sit on it on average."""
    offsets = np.array([grid.nearest(t)[1] for t in onsets])
    near = offsets[np.abs(offsets) <= ON_GRID * grid.step]
    shift = float(np.median(near)) if len(near) else 0.0
    return Grid(grid.times + shift, grid.division)


def clean(notes: list[Note]) -> list[Note]:
    return one_note_per_strike(drop_blips(notes))


def drop_blips(notes: list[Note]) -> list[Note]:
    """Removes notes that are both very short and very soft. A real grace note is short but not that soft."""
    return [note for note in notes if note.duration >= BLIP_SECONDS or note.velocity >= BLIP_VELOCITY]


def one_note_per_strike(notes: list[Note]) -> list[Note]:
    """Joins two reports of one key press, and ends a held note where the same key is struck again."""
    kept: list[Note] = []
    sounding: dict[int, int] = {}  # pitch to the place in kept of the last note on that key
    for note in sorted(notes, key=lambda each: (each.start, each.pitch)):
        place = sounding.get(note.pitch)
        previous = kept[place] if place is not None else None
        if previous and note.start - previous.start < SAME_STRIKE:
            end = max(previous.end, note.end)
            kept[place] = replace(previous, duration=end - previous.start, velocity=max(previous.velocity, note.velocity))
            continue
        if previous and previous.end > note.start:
            kept[place] = replace(previous, duration=note.start - previous.start)
        sounding[note.pitch] = len(kept)
        kept.append(note)
    return kept
