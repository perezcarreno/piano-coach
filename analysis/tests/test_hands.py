from piano_coach.hands import assign_hands, struck_together
from piano_coach.transcribe import Note


def chord(start, pitches, duration=0.4):
    return [Note(start, duration, pitch) for pitch in pitches]


def test_no_notes_need_no_hands():
    assert assign_hands([]) == []


def test_bass_note_goes_left_and_the_chord_above_it_goes_right():
    notes = chord(1.0, [36, 60, 64, 67])
    assert assign_hands(notes) == ["left", "right", "right", "right"]


def test_melody_above_middle_c_is_all_right_hand():
    notes = [Note(0.5 * step, 0.4, pitch) for step, pitch in enumerate([72, 74, 76, 77, 79])]
    assert set(assign_hands(notes)) == {"right"}


def test_line_below_middle_c_is_all_left_hand():
    notes = [Note(0.5 * step, 0.4, pitch) for step, pitch in enumerate([36, 43, 48, 43, 36])]
    assert set(assign_hands(notes)) == {"left"}


def test_chord_too_wide_for_one_hand_is_shared():
    notes = chord(1.0, [62, 65, 69, 84, 88])
    assert assign_hands(notes) == ["left", "left", "left", "right", "right"]


def test_melody_dipping_under_middle_c_stays_in_the_right_hand():
    # the left hand holds low C and G while the right hand plays E4, C4, A3, C4
    notes = []
    for beat, pitch in enumerate([64, 60, 57, 60]):
        notes += chord(0.5 * beat, [36, 43] if beat % 2 == 0 else [], duration=0.9)
        notes.append(Note(0.5 * beat, 0.4, pitch))
    notes.sort(key=lambda note: (note.start, note.pitch))
    hands = dict(zip([(note.start, note.pitch) for note in notes], assign_hands(notes)))
    assert hands[(1.0, 57)] == "right"
    assert hands[(1.0, 36)] == "left" and hands[(1.0, 43)] == "left"


def test_keys_struck_within_a_moment_are_one_group():
    notes = [Note(1.00, 0.4, 60), Note(1.02, 0.4, 64), Note(1.50, 0.4, 67)]
    assert struck_together(notes) == [[0, 1], [2]]
