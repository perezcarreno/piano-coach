import type { Note } from '../types';

const HARMONICS = [1, 0.6, 0.45, 0.3, 0.2, 0.12]; // upper partials so low notes are audible on small speakers
const FADE_SECONDS = 0.008;
const DECAY_PER_SECOND = 1.6;
const LEVEL = 0.1; // low enough that a full chord in both hands stays clean
const USUAL_VELOCITY = 64;

export function frequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

/**
 * A plain tone for every note, as samples. `speed` is the share of full speed (0.7 for 70 percent):
 * note times stretch with it and pitches stay put, matching the slowed recording.
 */
export function renderTones(notes: Note[], duration: number, speed: number, rate: number): Float32Array {
  const samples = new Float32Array(Math.ceil((duration / speed) * rate) + 1);
  for (const note of notes) {
    addTone(samples, note.t / speed, note.d / speed, frequency(note.pitch), loudness(note.velocity), rate);
  }
  return samples;
}

/** A harder strike is louder. The softest notes keep a third of the usual level so they can still be heard. */
export function loudness(velocity: number): number {
  return LEVEL * Math.max(1 / 3, Math.min(2, velocity / USUAL_VELOCITY));
}

function addTone(samples: Float32Array, start: number, length: number, hertz: number, level: number, rate: number): void {
  const first = Math.floor(start * rate);
  const count = Math.min(Math.floor(length * rate), samples.length - first);
  const fade = Math.max(1, Math.min(Math.floor(FADE_SECONDS * rate), count >> 1));
  const partials = HARMONICS.filter((_, k) => hertz * (k + 1) < rate / 2); // a partial above half the rate would fold back as a wrong note
  for (let i = 0; i < count; i++) {
    const seconds = i / rate;
    let value = 0;
    for (let k = 0; k < partials.length; k++) {
      value += partials[k] * Math.sin(2 * Math.PI * hertz * (k + 1) * seconds);
    }
    const edge = Math.min(1, i / fade, (count - 1 - i) / fade);
    samples[first + i] += level * value * edge * Math.exp(-DECAY_PER_SECOND * seconds);
  }
}
