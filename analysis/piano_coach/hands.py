"""Chooses a hand for each note by moving one split point along the keyboard through the song.

Notes below the split are for the left hand, the rest for the right. The split moves so that neither
hand has to stretch past its reach, and otherwise stays where it was.
"""

import numpy as np

from piano_coach.transcribe import Note

SPLITS = np.arange(36, 85)  # where the hands may meet, from C2 to C6
MIDDLE = 60  # with nothing else to go on, the hands meet at middle C
REACH = 14  # semitones one hand covers without moving, a ninth
SAME_MOMENT = 0.04  # notes starting this close together are struck together
RECENT_SECONDS = 1.0  # a hand is still near the keys it played this long ago
STRETCH = 1.0  # cost per semitone a hand must reach past its span at one moment
TRAVEL = 0.15  # cost per semitone a hand must move past its span within the recent seconds
LEAN = 0.02  # cost per semitone the split sits away from middle C
MOVE = 0.1  # cost per semitone the split moves, less after a rest


def assign_hands(notes: list[Note]) -> list[str]:
    """'left' or 'right' for each note, in the order given. Notes must be in time order."""
    if not notes:
        return []
    moments = struck_together(notes)
    costs = [_cost_of(notes, moments[0])]
    back: list[np.ndarray] = []
    for previous, moment in zip(moments, moments[1:]):
        rest = notes[moment[0]].start - max(notes[index].end for index in previous)
        move = MOVE * np.abs(SPLITS[:, None] - SPLITS[None, :]) / (1 + 2 * max(0.0, rest))
        arriving = costs[-1][None, :] + move  # row: the new split, column: the split before it
        back.append(arriving.argmin(axis=1))
        costs.append(arriving.min(axis=1) + _cost_of(notes, moment))
    hands = [""] * len(notes)
    choice = int(costs[-1].argmin())
    for place in range(len(moments) - 1, -1, -1):
        for index in moments[place]:
            hands[index] = "left" if notes[index].pitch < SPLITS[choice] else "right"
        if place:
            choice = int(back[place - 1][choice])
    return hands


def struck_together(notes: list[Note]) -> list[list[int]]:
    """The places of the notes, grouped into moments where keys go down together."""
    moments: list[list[int]] = []
    for index, note in enumerate(notes):
        if moments and note.start - notes[moments[-1][0]].start < SAME_MOMENT:
            moments[-1].append(index)
        else:
            moments.append([index])
    return moments


def _cost_of(notes: list[Note], moment: list[int]) -> np.ndarray:
    """How awkward each split is at one moment, one number per split."""
    now = notes[moment[0]].start
    earlier = range(_first_since(notes, moment[0], now - RECENT_SECONDS), moment[0])
    held = [notes[index].pitch for index in earlier if notes[index].end > now + SAME_MOMENT]
    recent = [notes[index].pitch for index in earlier]
    struck = [notes[index].pitch for index in moment]
    return (
        STRETCH * _over_reach(struck + held)
        + TRAVEL * _over_reach(struck + recent)
        + LEAN * np.abs(SPLITS - MIDDLE)
    )


def _first_since(notes: list[Note], before: int, seconds: float) -> int:
    index = before
    while index > 0 and notes[index - 1].start >= seconds:
        index -= 1
    return index


def _over_reach(pitches: list[int]) -> np.ndarray:
    """For each split, how many semitones past its reach each hand would have to cover, added up."""
    ordered = np.sort(np.asarray(pitches))
    below = np.searchsorted(ordered, SPLITS)  # how many of the pitches fall to the left hand
    last = len(ordered) - 1
    left = np.where(below > 0, ordered[np.clip(below - 1, 0, last)] - ordered[0], 0)
    right = np.where(below <= last, ordered[-1] - ordered[np.clip(below, 0, last)], 0)
    return np.maximum(0, left - REACH) + np.maximum(0, right - REACH)
