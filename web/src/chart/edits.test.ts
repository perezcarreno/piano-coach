import { describe, expect, it } from 'vitest';
import { History, likelyHand, noteAt, replaced, resized, shifted, swapped, transposed } from './edits';

const a = noteAt(1, 0.5, 57, 'left'); // the A below middle C

describe('notes', () => {
  it('takes its name from its pitch', () => {
    expect(a).toMatchObject({ pitch: 57, name: 'A', hand: 'left', velocity: 64 });
  });

  it('moves along the keyboard by semitones and takes the new name', () => {
    expect(transposed(a, 2)).toMatchObject({ pitch: 59, name: 'B', hand: 'left' });
    expect(transposed(a, 12)).toMatchObject({ pitch: 69, name: 'A' });
  });

  it('cannot leave the keyboard', () => {
    expect(transposed(noteAt(1, 0.5, 21, 'left'), -1)).toBeNull();
    expect(transposed(noteAt(1, 0.5, 108, 'right'), 1)).toBeNull();
  });

  it('can be given to the other hand', () => {
    expect(swapped(a)).toMatchObject({ hand: 'right', pitch: 57 });
    expect(swapped(swapped(a))).toEqual(a);
  });

  it('stays inside the song when shifted in time', () => {
    expect(shifted(a, 0.25, 10).t).toBe(1.25);
    expect(shifted(a, -5, 10).t).toBe(0);
    expect(shifted(a, 50, 10).t).toBe(9.5);
  });

  it('cannot be resized to nothing', () => {
    expect(resized(a, 0.8).d).toBe(0.8);
    expect(resized(a, -1).d).toBe(0.04);
  });
});

describe('note lists', () => {
  const b = noteAt(3, 0.5, 72, 'right');

  it('swaps one note and keeps time order', () => {
    const moved = shifted(a, 4, 10);
    expect(replaced([a, b], a, moved)).toEqual([b, moved]);
  });

  it('puts the lower key first when two notes start together', () => {
    const together = noteAt(3, 0.5, 48, 'left');
    expect(replaced([a, b], a, together)).toEqual([together, b]);
  });

  it('removes a note', () => {
    expect(replaced([a, b], a, null)).toEqual([b]);
  });

  it('guesses the hand for a new note from the closest key played around that moment', () => {
    expect(likelyHand([a, b], 62, 2)).toBe('left');
    expect(likelyHand([a, b], 67, 2)).toBe('right');
  });

  it('guesses from middle C when nothing is played nearby', () => {
    expect(likelyHand([a, b], 50, 30)).toBe('left');
    expect(likelyHand([a, b], 60, 30)).toBe('right');
  });
});

describe('History', () => {
  it('steps back and forward through versions', () => {
    const history = new History('one');
    history.push('two');
    history.push('three');
    expect(history.undo()).toBe(true);
    expect(history.current).toBe('two');
    expect(history.redo()).toBe(true);
    expect(history.current).toBe('three');
  });

  it('has nothing to undo at the start and nothing to redo after a new change', () => {
    const history = new History('one');
    expect(history.undo()).toBe(false);
    history.push('two');
    history.undo();
    history.push('other');
    expect(history.redo()).toBe(false);
    expect(history.current).toBe('other');
  });
});
