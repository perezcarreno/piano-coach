import numpy as np
import pytest

from piano_coach.cleanup import build_grid, clean, steady_beats
from piano_coach.transcribe import Note


def summary(notes):
    return [(round(n.start, 3), round(n.duration, 3), n.pitch) for n in notes]


def test_timing_is_left_as_played():
    notes = [Note(0.63, 0.20, 57), Note(1.275, 0.20, 64)]
    assert [n.start for n in clean(notes)] == [0.63, 1.275]


def test_short_faint_blip_is_removed():
    notes = [Note(0.60, 0.30, 60, 70), Note(0.95, 0.04, 78, 12), Note(1.20, 0.30, 64, 70)]
    assert [n.pitch for n in clean(notes)] == [60, 64]


def test_short_note_struck_firmly_is_kept():
    notes = [Note(0.60, 0.04, 72, 60), Note(0.64, 0.30, 74, 70)]
    assert len(clean(notes)) == 2


def test_soft_note_that_lasts_is_kept():
    notes = [Note(0.60, 0.50, 48, 14)]
    assert len(clean(notes)) == 1


def test_one_key_press_reported_twice_is_one_note():
    notes = [Note(0.60, 0.10, 60, 50), Note(0.62, 0.40, 60, 64)]
    assert summary(clean(notes)) == [(0.60, 0.42, 60)]
    assert clean(notes)[0].velocity == 64


def test_held_note_ends_where_its_key_is_struck_again():
    notes = [Note(0.60, 0.50, 60), Note(0.90, 0.30, 60)]
    assert summary(clean(notes)) == [(0.60, 0.30, 60), (0.90, 0.30, 60)]


def test_chord_keeps_every_key():
    notes = [Note(0.60, 0.50, 60), Note(0.60, 0.50, 64), Note(0.61, 0.50, 67)]
    assert [n.pitch for n in clean(notes)] == [60, 64, 67]


def test_notes_come_back_in_time_order():
    notes = [Note(1.0, 0.2, 64), Note(0.5, 0.2, 60)]
    assert [n.pitch for n in clean(notes)] == [60, 64]


def test_steady_song_gets_an_even_beat_covering_the_whole_song():
    jittery = 2.0 + 0.6 * np.arange(50) + np.tile([0.02, -0.02], 25)
    beats = steady_beats(jittery, duration=40.0)
    assert np.allclose(np.diff(beats), 0.6, atol=1e-3)
    assert beats[0] <= 0.6 and beats[-1] >= 40.0


def test_drifting_song_keeps_its_tracked_beats():
    drifting = np.cumsum(np.linspace(0.5, 0.7, 60))
    beats = steady_beats(drifting, duration=float(drifting[-1]))
    assert set(np.round(drifting, 6)) <= set(np.round(beats, 6))


@pytest.mark.parametrize("per_beat, expected", [(4, 4), (2, 4), (3, 3)])
def test_grid_follows_the_rhythm_the_notes_use(per_beat, expected):
    beats = list(1.0 + 0.6 * np.arange(60))
    onsets = list(1.0 + (0.6 / per_beat) * np.arange(60 * per_beat - 1) + 0.02)
    grid = build_grid(beats, 40.0, onsets)
    assert grid.division == expected
    assert abs(grid.nearest(onsets[10])[1]) < 0.005


def test_even_pulse_survives_tracker_slips_at_the_start_and_end():
    beats = 2.0 + 0.6 * np.arange(100)
    beats[:8] -= 0.25
    beats[-6:] += 0.3
    steady = steady_beats(beats, duration=65.0)
    assert np.allclose(np.diff(steady), 0.6, atol=1e-3)
    assert np.min(np.abs(steady - beats[50])) < 0.005


def test_even_pulse_survives_a_skipped_beat():
    beats = np.delete(2.0 + 0.6 * np.arange(100), 40)
    steady = steady_beats(beats, duration=65.0)
    assert np.allclose(np.diff(steady), 0.6, atol=1e-3)
