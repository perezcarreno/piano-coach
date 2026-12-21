from piano_coach import pipeline
from piano_coach.transcribe import Note


def tracked(monkeypatch, found):
    monkeypatch.setattr(pipeline, "track_beats", lambda recording: found[recording])


def test_beats_come_from_the_drums(monkeypatch):
    drums = [0.5 * beat for beat in range(20)]
    tracked(monkeypatch, {"drums": drums, "mix": [9.0]})
    assert pipeline.find_beats("drums", "mix", 10.0) == drums


def test_song_without_drums_is_tracked_whole(monkeypatch):
    whole = [0.6 * beat for beat in range(16)]
    tracked(monkeypatch, {"drums": [1.0, 2.0], "mix": whole})
    assert pipeline.find_beats("drums", "mix", 10.0) == whole


def test_recording_with_no_pulse_gets_an_even_beat(monkeypatch):
    tracked(monkeypatch, {"drums": [], "mix": [3.0]})
    assert pipeline.find_beats("drums", "mix", 2.0) == [0.0, 0.5, 1.0, 1.5]


def test_chart_notes_carry_a_name_a_hand_and_how_hard_they_were_struck():
    notes = [Note(1.0, 0.5, 36, 50), Note(1.0, 0.5, 66, 90)]
    assert pipeline.place(notes) == [
        {"t": 1.0, "d": 0.5, "pitch": 36, "name": "C", "hand": "left", "velocity": 50},
        {"t": 1.0, "d": 0.5, "pitch": 66, "name": "F#", "hand": "right", "velocity": 90},
    ]
