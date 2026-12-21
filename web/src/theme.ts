import type { Hand } from './types';

/** One neon color per hand: cyan for the left, magenta for the right. The cool color goes with the low notes. */
export const HAND_COLORS: Record<Hand, string> = { left: '#1fd9ff', right: '#ff2bc2' };

export const INK = '#07060e';
export const PAPER = '#e9ecff';
export const VOLT = '#fcee0a';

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
