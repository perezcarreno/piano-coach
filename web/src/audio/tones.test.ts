import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { type Voice, loudness, nearest, onset, renderTones } from './tones';

const rate = 1000;
const note = (t: number, d: number, pitch: number, velocity = 64): Note => ({ t, d, pitch, name: '', hand: 'left', velocity });
const loudest = (samples: Float32Array, from: number, to: number) =>
  samples.slice(from, to).reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
/** A recorded key that is one steady level for ten seconds, so the shape a note gives it is easy to read. */
const steady = (pitch: number): Voice => ({ pitch, rate, samples: new Float32Array(10 * rate).fill(1) });
/** A recorded key whose every sample is its own position, which shows how fast a note reads through it. */
const ramp = (pitch: number): Voice => ({ pitch, rate, samples: Float32Array.from({ length: 10 * rate }, (_, i) => i) });

describe('renderTones', () => {
  it('sounds while a note is held, then fades as the key is let go', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 1, rate, [steady(45)]);
    expect(loudest(samples, 0, 1000)).toBe(0);
    expect(samples[1250]).toBeCloseTo(loudness(64));
    expect(samples[1600]).toBeLessThan(samples[1500]);
    expect(samples[1600]).toBeGreaterThan(0);
    expect(loudest(samples, 1800, 3000)).toBe(0);
  });

  it('stretches note times when the song is slowed', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 0.5, rate, [steady(45)]);
    expect(samples.length).toBe(6001);
    expect(loudest(samples, 0, 2000)).toBe(0);
    expect(samples[2900]).toBeCloseTo(loudness(64));
    expect(loudest(samples, 3300, 6000)).toBe(0);
  });

  it('plays a key struck harder louder', () => {
    const soft = renderTones([note(1, 0.5, 45, 40)], 3, 1, rate, [steady(45)]);
    const hard = renderTones([note(1, 0.5, 45, 110)], 3, 1, rate, [steady(45)]);
    expect(loudest(hard, 1000, 1500)).toBeGreaterThan(1.5 * loudest(soft, 1000, 1500));
  });

  it('tunes the recorded key up or down to the pitch of the note', () => {
    const level = loudness(64);
    const same = renderTones([note(0, 1, 60)], 2, 1, rate, [ramp(60)]);
    const octaveUp = renderTones([note(0, 1, 72)], 2, 1, rate, [ramp(60)]);
    const octaveDown = renderTones([note(0, 1, 48)], 2, 1, rate, [ramp(60)]);
    expect(same[100] / level).toBeCloseTo(100);
    expect(octaveUp[100] / level).toBeCloseTo(200);
    expect(octaveDown[100] / level).toBeCloseTo(50);
  });

  it('keeps the pitch when the song is slowed', () => {
    const slowed = renderTones([note(0, 1, 60)], 2, 0.5, rate, [ramp(60)]);
    expect(slowed[100] / loudness(64)).toBeCloseTo(100);
  });

  it('lets even the quickest tap be heard', () => {
    const samples = renderTones([note(1, 0.001, 45)], 3, 1, rate, [steady(45)]);
    expect(samples[1050]).toBeCloseTo(loudness(64));
  });

  it('stops at the end of the song and of the recorded key', () => {
    const short: Voice = { pitch: 45, rate, samples: new Float32Array(100).fill(1) };
    expect(loudest(renderTones([note(2.9, 1, 45)], 3, 1, rate, [steady(45)]), 2900, 3001)).toBeGreaterThan(0);
    expect(loudest(renderTones([note(1, 1, 45)], 3, 1, rate, [short]), 1100, 3000)).toBe(0);
  });

  it('is silent until the recorded keys have loaded', () => {
    expect(loudest(renderTones([note(1, 0.5, 45)], 3, 1, rate, []), 0, 3001)).toBe(0);
  });
});

describe('recorded keys', () => {
  it('uses the one closest in pitch', () => {
    const voices = [steady(57), steady(60), steady(63)];
    expect(nearest(voices, 61).pitch).toBe(60);
    expect(nearest(voices, 62).pitch).toBe(63);
    expect(nearest(voices, 20).pitch).toBe(57);
  });

  it('start where their sound does, not in the silence before it', () => {
    const recording = new Float32Array(1000);
    recording.fill(0.001, 0, 300); // noise far below the strike
    recording.fill(0.8, 300);
    expect(onset(recording, rate)).toBe(298);
    expect(onset(new Float32Array(1000).fill(0.5), rate)).toBe(0);
  });
});

describe('loudness', () => {
  it('keeps the softest notes audible', () => {
    expect(loudness(1)).toBeCloseTo(loudness(64) / 3);
  });
});
