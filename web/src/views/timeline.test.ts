import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { rowsFor } from './timeline';

const note = (pitch: number): Note => ({ t: 0, d: 0.5, pitch, name: '', hand: 'right', velocity: 64 });

describe('rowsFor', () => {
  it('shows every key the notes use, with a few spare ones on each side', () => {
    expect(rowsFor([note(40), note(80)])).toEqual({ lo: 37, hi: 83 });
  });

  it('never shows fewer than two octaves', () => {
    const rows = rowsFor([note(60), note(62)]);
    expect(rows).toEqual({ lo: 49, hi: 73 });
    expect(rows.lo).toBeLessThan(60);
    expect(rows.hi).toBeGreaterThan(62);
  });

  it('stays on the keyboard at both ends', () => {
    expect(rowsFor([note(21), note(108)])).toEqual({ lo: 21, hi: 108 });
    expect(rowsFor([note(22)])).toEqual({ lo: 21, hi: 45 });
    expect(rowsFor([note(107)])).toEqual({ lo: 84, hi: 108 });
  });

  it('shows the keys around middle C for a song with no notes', () => {
    const rows = rowsFor([]);
    expect(rows.lo).toBeLessThan(60);
    expect(rows.hi).toBeGreaterThan(60);
  });
});
