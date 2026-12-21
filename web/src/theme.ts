import type { Hand } from './types';

/** One color per hand: steel for the left, copper for the right. The cool color goes with the low notes. */
export const HAND_COLORS: Record<Hand, string> = { left: '#8fb0f5', right: '#ee7440' };

export const INK = '#100d0b';
export const PAPER = '#efe6d8';
export const BRASS = '#e9b872';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(pitch: number): string {
  return NAMES[((pitch % 12) + 12) % 12];
}

/** The name of one key, with its octave: middle C is C4. */
export function keyName(pitch: number): string {
  return `${noteName(pitch)}${Math.floor(pitch / 12) - 1}`;
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
