from types import SimpleNamespace

from piano_coach.transcribe import notes_from


def heard(start, end, pitch, velocity=64):
    return SimpleNamespace(start=start, end=end, pitch=pitch, velocity=velocity)


def test_each_key_press_becomes_a_note():
    notes = notes_from([heard(1.0, 1.5, 60, 80)])
    assert [(n.start, n.duration, n.pitch, n.velocity) for n in notes] == [(1.0, 0.5, 60, 80)]


def test_notes_are_in_time_order_with_chords_low_to_high():
    notes = notes_from([heard(2.0, 2.5, 67), heard(1.0, 1.5, 64), heard(1.0, 1.5, 48)])
    assert [n.pitch for n in notes] == [48, 64, 67]


def test_pedal_moves_and_pitches_off_the_keyboard_are_left_out():
    notes = notes_from([heard(1.0, 3.0, -64), heard(1.0, 1.5, 20), heard(1.0, 1.5, 109), heard(1.0, 1.5, 21), heard(1.0, 1.5, 108)])
    assert [n.pitch for n in notes] == [21, 108]


def test_event_with_no_length_is_left_out():
    assert notes_from([heard(1.0, 1.0, 60)]) == []
