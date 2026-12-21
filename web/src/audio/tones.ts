import type { Note } from '../types';

/** One recorded key of a real piano: the pitch that was struck and the sound from the strike on. */
export interface Voice {
  pitch: number; // MIDI number
  rate: number; // samples a second
  samples: Float32Array;
}

const RELEASE_SECONDS = 0.22; // how long a string keeps sounding once its key is let go
const SHORTEST_SECONDS = 0.09; // even the quickest tap lets the hammer speak
const LEVEL = 0.6; // low enough that a full chord in both hands stays clean
const USUAL_VELOCITY = 64;
const QUIET = 0.02; // as a share of the loudest moment: where the lead-in silence of a recording ends
const LEAD_SECONDS = 0.002; // kept before that point, so the strike is not clipped

/**
 * The piano part as sound, built from recorded keys. Each note plays the nearest recorded key, tuned to its
 * own pitch, and fades once it is let go. `speed` is the share of full speed (0.7 for 70 percent): note
 * times stretch with it and pitches stay put, matching the slowed recording.
 */
export function renderTones(notes: Note[], duration: number, speed: number, rate: number, voices: Voice[]): Float32Array {
  const samples = new Float32Array(Math.ceil((duration / speed) * rate) + 1);
  if (!voices.length) return samples;
  for (const note of notes) {
    const voice = nearest(voices, note.pitch);
    const step = (voice.rate / rate) * 2 ** ((note.pitch - voice.pitch) / 12); // recorded samples for each one written
    addTone(samples, voice.samples, step, note.t / speed, Math.max(SHORTEST_SECONDS, note.d / speed), loudness(note.velocity), rate);
  }
  return samples;
}

/** A harder strike is louder. The softest notes keep a third of the usual level so they can still be heard. */
export function loudness(velocity: number): number {
  return LEVEL * Math.max(1 / 3, Math.min(2, velocity / USUAL_VELOCITY));
}

/** The recorded key closest in pitch, so it has to be tuned up or down as little as possible. */
export function nearest(voices: Voice[], pitch: number): Voice {
  return voices.reduce((best, voice) => (Math.abs(voice.pitch - pitch) < Math.abs(best.pitch - pitch) ? voice : best));
}

/** Where a recording's sound begins. The files start with a little silence, which would make every note late. */
export function onset(samples: Float32Array, rate: number): number {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  const first = samples.findIndex((value) => Math.abs(value) > peak * QUIET);
  return Math.max(0, first - Math.round(LEAD_SECONDS * rate));
}

function addTone(samples: Float32Array, voice: Float32Array, step: number, start: number, held: number, level: number, rate: number): void {
  const first = Math.floor(start * rate);
  const down = Math.floor(held * rate);
  const release = Math.max(1, Math.floor(RELEASE_SECONDS * rate));
  const count = Math.min(down + release, samples.length - first, Math.floor((voice.length - 1) / step));
  for (let i = 0; i < count; i++) {
    const at = i * step;
    const whole = at | 0;
    const value = voice[whole] + (voice[whole + 1] - voice[whole]) * (at - whole);
    const fade = i < down ? 1 : (1 - (i - down) / release) ** 2;
    samples[first + i] += level * value * fade;
  }
}
