import { noteName } from '../theme';
import type { Hand, Note } from '../types';

export const LOWEST = 21; // A0, the lowest key of a piano
export const HIGHEST = 108; // C8, the highest
export const MIDDLE_C = 60;
export const SHORTEST = 0.04; // seconds
const USUAL_VELOCITY = 64;
const NEARBY_SECONDS = 2;

export function sorted(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => a.t - b.t || a.pitch - b.pitch);
}

/** A note on one key. Its name follows from the pitch. */
export function noteAt(t: number, d: number, pitch: number, hand: Hand, velocity = USUAL_VELOCITY): Note {
  return { t, d, pitch, name: noteName(pitch), hand, velocity };
}

/** The same note earlier or later, kept inside the song. */
export function shifted(note: Note, seconds: number, duration: number): Note {
  const t = Math.max(0, Math.min(duration - note.d, note.t + seconds));
  return { ...note, t: Math.round(t * 1000) / 1000 };
}

export function resized(note: Note, length: number): Note {
  return { ...note, d: Math.round(Math.max(SHORTEST, length) * 1000) / 1000 };
}

/** The note moved up or down the keyboard by semitones. Null when that would leave the keyboard. */
export function transposed(note: Note, semitones: number): Note | null {
  const pitch = note.pitch + semitones;
  if (pitch < LOWEST || pitch > HIGHEST) return null;
  return { ...note, pitch, name: noteName(pitch) };
}

/** The same note given to the other hand. */
export function swapped(note: Note): Note {
  return { ...note, hand: note.hand === 'left' ? 'right' : 'left' };
}

/** A list with one note swapped for another (or removed, when the replacement is null), back in time order. */
export function replaced(notes: Note[], old: Note, next: Note | null): Note[] {
  const rest = notes.filter((note) => note !== old);
  return next ? sorted([...rest, next]) : rest;
}

/**
 * The hand a new note most likely belongs to: the hand playing the closest key around that moment.
 * With no notes nearby, keys below middle C go to the left hand.
 */
export function likelyHand(notes: Note[], pitch: number, t: number): Hand {
  let best: Note | null = null;
  for (const note of notes) {
    if (Math.abs(note.t - t) > NEARBY_SECONDS) continue;
    if (!best || Math.abs(note.pitch - pitch) < Math.abs(best.pitch - pitch)) best = note;
  }
  if (best) return best.hand;
  return pitch < MIDDLE_C ? 'left' : 'right';
}

/** Undo and redo over whole versions of something. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(public current: T) {}

  push(next: T): void {
    this.past.push(this.current);
    this.current = next;
    this.future = [];
  }

  undo(): boolean {
    const previous = this.past.pop();
    if (previous === undefined) return false;
    this.future.push(this.current);
    this.current = previous;
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (next === undefined) return false;
    this.past.push(this.current);
    this.current = next;
    return true;
  }

  reset(value: T): void {
    this.past = [];
    this.future = [];
    this.current = value;
  }
}
