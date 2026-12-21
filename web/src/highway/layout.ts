import type { Note } from '../types';

/** The stretch of keyboard on screen, as MIDI pitches. Both ends are white keys. */
export interface KeyRange {
  lo: number;
  hi: number;
}

export const LOWEST = 21; // A0
export const HIGHEST = 108; // C8
export const FEWEST_OCTAVES = 3; // a song using only a few keys still gets a keyboard that looks like one
export const HOME: KeyRange = { lo: 48, hi: 83 }; // C3 to B5, for a song with no notes
export const FULL: KeyRange = { lo: LOWEST, hi: HIGHEST };
export const WATCH = { behind: 6, ahead: 20 }; // seconds of song around now that the elastic keyboard makes room for

const KEY_PLACES = [0.5, 1, 1.5, 2, 2.5, 3.5, 4, 4.5, 5, 5.5, 6, 6.5]; // within one octave, in white-key widths
const BLACK = new Set([1, 3, 6, 8, 10]);

export function isBlack(pitch: number): boolean {
  return BLACK.has(pitch % 12);
}

/** Sideways middle of a key, in white-key widths. A black key sits on the line between its two neighbors. */
export function keyCenter(pitch: number): number {
  return Math.floor(pitch / 12) * 7 + KEY_PLACES[pitch % 12];
}

/** The left and right edge of a stretch of keyboard, in white-key widths. */
export function edges(range: KeyRange): { left: number; right: number } {
  return { left: keyCenter(range.lo) - 0.5, right: keyCenter(range.hi) + 0.5 };
}

/** Whole octaves from a C to a B that hold two pitches, and never fewer than a few octaves. */
function octavesHolding(lowest: number, highest: number): KeyRange {
  let lo = Math.floor(lowest / 12) * 12;
  let hi = Math.floor(highest / 12) * 12 + 11;
  while (hi - lo + 1 < FEWEST_OCTAVES * 12) {
    if (lo + hi > 131 && lo >= 24) lo -= 12; // grow toward middle C first
    else hi += 12;
  }
  return { lo: Math.max(LOWEST, lo), hi: Math.min(HIGHEST, hi) };
}

/** The keyboard a whole song needs: the octaves that hold every one of its notes. */
export function rangeFor(notes: Note[]): KeyRange {
  if (!notes.length) return HOME;
  let lowest = Infinity;
  let highest = -Infinity;
  for (const note of notes) {
    lowest = Math.min(lowest, note.pitch);
    highest = Math.max(highest, note.pitch);
  }
  return octavesHolding(lowest, highest);
}

/**
 * The keyboard the song needs around one moment: the octaves that hold the notes of the last few seconds
 * and of a good while ahead. It grows before wider music arrives and shrinks once that music is well
 * behind. None when no note is near.
 */
export function rangeNear(notes: Note[], time: number, longest: number): KeyRange | null {
  const from = time - WATCH.behind;
  const until = time + WATCH.ahead;
  let lowest = Infinity;
  let highest = -Infinity;
  for (let index = firstAtOrAfter(notes, from - longest); index < notes.length && notes[index].t <= until; index++) {
    const note = notes[index];
    if (note.t + note.d < from) continue;
    lowest = Math.min(lowest, note.pitch);
    highest = Math.max(highest, note.pitch);
  }
  return lowest > highest ? null : octavesHolding(lowest, highest);
}

/** Every white key of the piano, lowest first. A stretch of keyboard begins and ends on one. */
export function whiteKeys(): number[] {
  const keys: number[] = [];
  for (let pitch = LOWEST; pitch <= HIGHEST; pitch++) if (!isBlack(pitch)) keys.push(pitch);
  return keys;
}

/** A stretch of keyboard picked by hand, put in order and made at least an octave long. */
export function pickedRange(from: number, to: number): KeyRange {
  const lo = Math.max(LOWEST, Math.min(from, to));
  const hi = Math.min(HIGHEST, Math.max(from, to));
  if (hi - lo >= 12) return { lo, hi };
  return lo + 12 <= HIGHEST ? { lo, hi: lo + 12 } : { lo: HIGHEST - 12, hi: HIGHEST };
}

/** Index of the first note starting at or after a moment. Notes are in time order. */
export function firstAtOrAfter(notes: Note[], seconds: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (notes[middle].t < seconds) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The longest any note is held, so a search for sounding notes knows how far back to look. */
export function longestNote(notes: Note[]): number {
  return notes.reduce((longest, note) => Math.max(longest, note.d), 0);
}
