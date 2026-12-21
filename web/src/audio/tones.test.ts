import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { frequency, loudness, renderTones } from './tones';

const note = (t: number, d: number, pitch: number, velocity = 64): Note => ({ t, d, pitch, name: '', hand: 'left', velocity });
const loudest = (samples: Float32Array, from: number, to: number) =>
  samples.slice(from, to).reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);

describe('frequency', () => {
  it('gives concert pitch for A4 and the lowest key of a piano', () => {
    expect(frequency(69)).toBeCloseTo(440);
    expect(frequency(21)).toBeCloseTo(27.5, 1);
  });
});

describe('renderTones', () => {
  const rate = 1000;

  it('sounds only while a note is held', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 1, rate);
    expect(loudest(samples, 0, 1000)).toBe(0);
    expect(loudest(samples, 1000, 1500)).toBeGreaterThan(0.05);
    expect(loudest(samples, 1500, 3000)).toBe(0);
  });

  it('stretches note times when the song is slowed', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 0.5, rate);
    expect(samples.length).toBe(6001);
    expect(loudest(samples, 0, 2000)).toBe(0);
    expect(loudest(samples, 2000, 3000)).toBeGreaterThan(0.05);
    expect(loudest(samples, 3000, 6000)).toBe(0);
  });

  it('starts and ends each note without a click', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 1, rate);
    expect(Math.abs(samples[1000])).toBeLessThan(0.01);
    expect(Math.abs(samples[1499])).toBeLessThan(0.01);
  });

  it('plays a key struck harder louder', () => {
    const soft = renderTones([note(1, 0.5, 45, 40)], 3, 1, rate);
    const hard = renderTones([note(1, 0.5, 45, 110)], 3, 1, rate);
    expect(loudest(hard, 1000, 1500)).toBeGreaterThan(1.5 * loudest(soft, 1000, 1500));
  });

  it('leaves out partials too high for the sample rate', () => {
    const samples = renderTones([note(0, 1, 93)], 1, 1, 8000); // A6 is 1760 Hz, so only two partials fit under 4000 Hz
    expect(loudest(samples, 0, 8000)).toBeLessThan(loudness(64) * 1.6 + 0.001);
  });
});

describe('loudness', () => {
  it('keeps the softest notes audible', () => {
    expect(loudness(1)).toBeCloseTo(loudness(64) / 3);
  });
});
