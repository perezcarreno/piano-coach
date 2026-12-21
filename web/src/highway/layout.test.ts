import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { HOME, edges, firstAtOrAfter, isBlack, keyCenter, longestNote, pickedRange, rangeFor, rangeNear, whiteKeys } from './layout';

const note = (t: number, pitch: number, d = 0.5): Note => ({ t, d, pitch, name: '', hand: 'right', velocity: 64 });

describe('keys', () => {
  it('knows the black keys', () => {
    expect([60, 62, 64, 65, 67, 69, 71].some(isBlack)).toBe(false);
    expect([61, 63, 66, 68, 70].every(isBlack)).toBe(true);
  });

  it('places white keys one width apart', () => {
    expect(keyCenter(62) - keyCenter(60)).toBe(1);
    expect(keyCenter(65) - keyCenter(64)).toBe(1);
    expect(keyCenter(72) - keyCenter(60)).toBe(7);
  });

  it('places a black key on the line between its neighbors', () => {
    expect(keyCenter(61)).toBe((keyCenter(60) + keyCenter(62)) / 2);
    expect(keyCenter(70)).toBe((keyCenter(69) + keyCenter(71)) / 2);
  });

  it('measures a stretch of keyboard from edge to edge', () => {
    const { left, right } = edges({ lo: 48, hi: 83 });
    expect(right - left).toBe(21);
  });
});

describe('rangeFor', () => {
  it('shows whole octaves that hold every note', () => {
    expect(rangeFor([note(0, 38), note(1, 86)])).toEqual({ lo: 36, hi: 95 });
  });

  it('never shows fewer than three octaves', () => {
    expect(rangeFor([note(0, 60), note(1, 64)])).toEqual({ lo: 48, hi: 83 });
    expect(rangeFor([note(0, 40)])).toEqual({ lo: 36, hi: 71 });
    expect(rangeFor([note(0, 100)])).toEqual({ lo: 72, hi: 107 });
  });

  it('stops at the ends of the piano', () => {
    expect(rangeFor([note(0, 21), note(1, 108)])).toEqual({ lo: 21, hi: 108 });
  });

  it('shows the middle of the keyboard for a song with no notes', () => {
    expect(rangeFor([])).toEqual(HOME);
  });
});

describe('rangeNear', () => {
  const song = [note(0, 60), note(10, 64), note(40, 30), note(41, 62), note(50, 64), note(100, 65)];

  it('shows only the octaves in use around now', () => {
    expect(rangeNear(song, 5, 0.5)).toEqual({ lo: 48, hi: 83 });
  });

  it('grows before lower or higher music arrives', () => {
    expect(rangeNear(song, 14, 0.5)).toEqual({ lo: 48, hi: 83 });
    expect(rangeNear(song, 21, 0.5)).toEqual({ lo: 24, hi: 71 });
  });

  it('shrinks again once that music is well behind', () => {
    expect(rangeNear(song, 45, 0.5)).toEqual({ lo: 24, hi: 71 });
    expect(rangeNear(song, 48, 0.5)).toEqual({ lo: 48, hi: 83 });
  });

  it('keeps room for a long note that is still held', () => {
    expect(rangeNear([note(0, 30, 30), note(20, 60)], 25, 30)).toEqual({ lo: 24, hi: 71 });
  });

  it('has nothing to say when no note is near', () => {
    expect(rangeNear(song, 70, 0.5)).toBeNull();
  });
});

describe('a stretch of keyboard picked by hand', () => {
  it('begins and ends on white keys', () => {
    expect(whiteKeys().length).toBe(52);
    expect(whiteKeys().some(isBlack)).toBe(false);
  });

  it('is put in order and is at least an octave long', () => {
    expect(pickedRange(72, 48)).toEqual({ lo: 48, hi: 72 });
    expect(pickedRange(60, 64)).toEqual({ lo: 60, hi: 72 });
    expect(pickedRange(105, 108)).toEqual({ lo: 96, hi: 108 });
  });
});

describe('searching notes', () => {
  it('finds the first note at or after a moment', () => {
    const notes = [note(1, 60), note(2, 60), note(2, 64), note(5, 60)];
    expect(firstAtOrAfter(notes, 0)).toBe(0);
    expect(firstAtOrAfter(notes, 2)).toBe(1);
    expect(firstAtOrAfter(notes, 2.5)).toBe(3);
    expect(firstAtOrAfter(notes, 9)).toBe(4);
  });

  it('knows how long the longest note is held', () => {
    expect(longestNote([note(1, 60, 0.5), note(2, 60, 3), note(4, 60, 1)])).toBe(3);
    expect(longestNote([])).toBe(0);
  });
});
