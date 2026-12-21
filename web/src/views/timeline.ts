import { HIGHEST, LOWEST, likelyHand, noteAt, replaced, resized, shifted, swapped, transposed } from '../chart/edits';
import { isBlack } from '../highway/layout';
import { HAND_COLORS, INK, PAPER, clock, keyName } from '../theme';
import type { Chart, Note } from '../types';
import { fitCanvas } from '../ui/dom';

const GUTTER = 52; // room for the keys down the left side
const RULER = 28; // the strip of time marks along the top
const PLAYHEAD = 0.3; // share of the width where the current moment sits
const EDGE = 9; // pixels at the right end of a note that resize it
const ZOOMS = [110, 190, 320, 520]; // pixels per second
const SPARE_KEYS = 3; // rows above and below the song's notes, so a note can be dragged past them
const FEWEST_ROWS = 24;

export interface TimelineHost {
  notes(): Note[];
  change(notes: Note[], selected: Note | null): void;
  seek(seconds: number): void;
}

interface Drag {
  note: Note;
  x: number;
  y: number;
  resizing: boolean;
  moved: boolean;
}

/** The keys the editor shows as rows: every key the notes use, a few spare ones, and never fewer than two octaves. */
export function rowsFor(notes: Note[]): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const note of notes) {
    lo = Math.min(lo, note.pitch);
    hi = Math.max(hi, note.pitch);
  }
  if (lo === Infinity) lo = hi = 60;
  lo -= SPARE_KEYS;
  hi += SPARE_KEYS;
  while (hi - lo + 1 < FEWEST_ROWS) {
    lo -= 1;
    hi += 1;
  }
  const below = Math.max(0, LOWEST - lo);
  const above = Math.max(0, hi - HIGHEST);
  return { lo: Math.max(LOWEST, lo - above), hi: Math.min(HIGHEST, hi + below) };
}

/** The flat view of the song for fixing notes: one row per key, click to select, drag to move, pull the end to resize. */
export class Timeline {
  selected: Note | null = null;

  private zoom = 1;
  private now = 0;
  private drag: Drag | null = null;
  private draft: Note[] | null = null;
  private rows = { lo: 48, hi: 72 };

  constructor(private readonly canvas: HTMLCanvasElement, private readonly chart: Chart, private readonly host: TimelineHost) {
    canvas.addEventListener('pointerdown', (event) => this.press(event));
    canvas.addEventListener('pointermove', (event) => this.move(event));
    canvas.addEventListener('pointerup', () => this.release());
    canvas.addEventListener('dblclick', (event) => this.add(event));
    canvas.addEventListener('wheel', (event) => this.scroll(event), { passive: false });
  }

  zoomBy(steps: number): void {
    this.zoom = Math.max(0, Math.min(ZOOMS.length - 1, this.zoom + steps));
  }

  /** Runs an edit on the selected note. The edit returns the new note, or null to leave it alone. */
  edit(change: (note: Note) => Note | null): void {
    if (!this.selected) return;
    const next = change(this.selected);
    if (next) this.host.change(replaced(this.host.notes(), this.selected, next), next);
  }

  nudge(seconds: number): void {
    this.edit((note) => shifted(note, seconds, this.chart.duration));
  }

  transpose(semitones: number): void {
    this.edit((note) => transposed(note, semitones));
  }

  swapHand(): void {
    this.edit(swapped);
  }

  remove(): void {
    if (this.selected) this.host.change(replaced(this.host.notes(), this.selected, null), null);
  }

  draw(time: number): void {
    this.now = time;
    if (!this.drag) this.rows = rowsFor(this.host.notes()); // the rows hold still while a note is being dragged
    const { width, height, pen } = fitCanvas(this.canvas);
    pen.clearRect(0, 0, width, height);
    this.drawRows(pen, width);
    this.drawGrid(pen, width, height);
    for (const note of this.draft ?? this.host.notes()) this.drawNote(pen, note, width);
    this.drawKeys(pen, height);
    const x = this.x(time);
    pen.fillStyle = PAPER;
    pen.fillRect(x - 1, 4, 2, height - 8);
  }

  private get scale(): number {
    return ZOOMS[this.zoom];
  }

  private x(seconds: number): number {
    return GUTTER + (this.canvas.clientWidth - GUTTER) * PLAYHEAD + (seconds - this.now) * this.scale;
  }

  private timeAt(x: number): number {
    return this.now + (x - GUTTER - (this.canvas.clientWidth - GUTTER) * PLAYHEAD) / this.scale;
  }

  private get rowHeight(): number {
    return (this.canvas.clientHeight - RULER - 6) / (this.rows.hi - this.rows.lo + 1);
  }

  /** Top edge of a key's row. High keys are at the top. */
  private top(pitch: number): number {
    return RULER + (this.rows.hi - pitch) * this.rowHeight;
  }

  private pitchAt(y: number): number {
    const row = Math.floor((y - RULER) / this.rowHeight);
    return Math.max(this.rows.lo, Math.min(this.rows.hi, this.rows.hi - row));
  }

  private box(note: Note): { left: number; right: number; top: number; bottom: number } {
    const left = this.x(note.t);
    const top = this.top(note.pitch);
    return { left, right: Math.max(left + 10, this.x(note.t + note.d)), top: top + 1, bottom: top + Math.max(4, this.rowHeight - 1) };
  }

  private noteUnder(x: number, y: number): Note | null {
    const notes = this.host.notes();
    for (let index = notes.length - 1; index >= 0; index--) {
      const box = this.box(notes[index]);
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return notes[index];
    }
    return null;
  }

  /** A band for every key: darker for the black keys, with a line under every C. */
  private drawRows(pen: CanvasRenderingContext2D, width: number): void {
    for (let pitch = this.rows.lo; pitch <= this.rows.hi; pitch++) {
      const top = this.top(pitch);
      if (isBlack(pitch)) {
        pen.fillStyle = 'rgba(0,0,0,0.32)';
        pen.fillRect(GUTTER, top, width - GUTTER, this.rowHeight);
      }
      const underC = pitch % 12 === 0;
      const underF = pitch % 12 === 5;
      if (underC || underF) {
        pen.fillStyle = underC ? 'rgba(233,236,255,0.22)' : 'rgba(233,236,255,0.07)';
        pen.fillRect(GUTTER, Math.round(top + this.rowHeight), width - GUTTER, 1);
      }
    }
  }

  private drawGrid(pen: CanvasRenderingContext2D, width: number, height: number): void {
    pen.font = '500 12px "DM Mono", monospace';
    pen.textBaseline = 'middle';
    pen.textAlign = 'left';
    const first = Math.max(0, Math.floor(this.timeAt(GUTTER)));
    const labelEvery = this.scale >= 150 ? 1 : this.scale >= 80 ? 2 : 5;
    for (let second = first; this.x(second) < width && second <= this.chart.duration; second++) {
      const major = second % labelEvery === 0;
      pen.fillStyle = major ? 'rgba(233,236,255,0.55)' : 'rgba(233,236,255,0.2)';
      pen.fillRect(this.x(second), major ? 0 : RULER - 8, 1, major ? RULER : 8);
      if (major) pen.fillText(clock(second), this.x(second) + 5, RULER / 2);
    }
    this.chart.beats.forEach((beat, index) => {
      const x = this.x(beat);
      if (x < GUTTER || x > width) return;
      pen.fillStyle = index % 4 === 0 ? 'rgba(233,236,255,0.12)' : 'rgba(233,236,255,0.055)';
      pen.fillRect(x, RULER, 1, height - RULER);
    });
  }

  private drawNote(pen: CanvasRenderingContext2D, note: Note, width: number): void {
    const box = this.box(note);
    if (box.right < GUTTER || box.left > width) return;
    const color = HAND_COLORS[note.hand];
    const sounding = this.now >= note.t && this.now < note.t + note.d;
    const chosen = note === this.selected;
    const tall = box.bottom - box.top;
    pen.beginPath();
    pen.roundRect(box.left, box.top, box.right - box.left - 1, tall, Math.min(4, tall / 2));
    pen.fillStyle = sounding ? color : color + '88';
    pen.fill();
    pen.lineWidth = chosen ? 2 : 1;
    pen.strokeStyle = chosen ? PAPER : color;
    pen.stroke();
    if (chosen) {
      pen.fillStyle = PAPER;
      pen.fillRect(box.right - 5, box.top + 2, 2, tall - 4);
    }
    if (tall >= 11 && box.right - box.left > 26) {
      pen.fillStyle = sounding ? INK : PAPER;
      pen.textAlign = 'left';
      pen.font = `600 ${Math.min(12, Math.floor(tall - 1))}px "Instrument Sans Variable", sans-serif`;
      pen.fillText(note.name, box.left + 5, box.top + tall / 2 + 1);
    }
  }

  /** The keyboard on its side down the left edge, with the name of every C. */
  private drawKeys(pen: CanvasRenderingContext2D, height: number): void {
    const keysWidth = GUTTER - 4;
    const blackWidth = Math.round(keysWidth * 0.58);
    pen.fillStyle = INK;
    pen.fillRect(0, 0, GUTTER, height);
    pen.fillStyle = '#c4c9e6';
    pen.fillRect(0, this.top(this.rows.hi), keysWidth, this.top(this.rows.lo - 1) - this.top(this.rows.hi));
    pen.textAlign = 'right';
    pen.textBaseline = 'middle';
    pen.font = '500 11px "DM Mono", monospace';
    for (let pitch = this.rows.lo; pitch <= this.rows.hi; pitch++) {
      const top = this.top(pitch);
      pen.fillStyle = '#0b0a16';
      if (isBlack(pitch)) {
        pen.fillRect(0, top, blackWidth, this.rowHeight);
        pen.fillRect(blackWidth, Math.round(top + this.rowHeight / 2), keysWidth - blackWidth, 1); // two white keys meet behind a black one
      } else if (pitch % 12 === 0 || pitch % 12 === 5) {
        pen.fillRect(0, Math.round(top + this.rowHeight), keysWidth, 1); // and side by side where there is none
      }
      if (pitch % 12 === 0 && this.rowHeight >= 8) pen.fillText(keyName(pitch), keysWidth - 4, top + this.rowHeight / 2 + 1);
    }
  }

  private press(event: PointerEvent): void {
    const { offsetX: x, offsetY: y } = event;
    if (y < RULER) {
      this.host.seek(this.timeAt(x));
      return;
    }
    const note = this.noteUnder(x, y);
    this.selected = note;
    if (!note) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.drag = { note, x, y, resizing: x > this.box(note).right - EDGE, moved: false };
  }

  private move(event: PointerEvent): void {
    const { offsetX: x, offsetY: y } = event;
    if (!this.drag) {
      const note = y >= RULER ? this.noteUnder(x, y) : null;
      this.canvas.style.cursor = !note ? 'default' : x > this.box(note).right - EDGE ? 'ew-resize' : 'grab';
      return;
    }
    const seconds = (x - this.drag.x) / this.scale;
    const keys = this.pitchAt(y) - this.pitchAt(this.drag.y);
    if (!this.drag.moved && Math.abs(x - this.drag.x) < 3 && keys === 0) return;
    this.drag.moved = true;
    const next = this.drag.resizing ? resized(this.drag.note, this.drag.note.d + seconds) : this.dragged(this.drag.note, seconds, keys);
    this.draft = replaced(this.host.notes(), this.drag.note, next);
    this.selected = next;
  }

  private dragged(note: Note, seconds: number, keys: number): Note {
    const moved = shifted(note, seconds, this.chart.duration);
    return transposed(moved, keys) ?? moved;
  }

  private release(): void {
    if (this.draft) this.host.change(this.draft, this.selected);
    this.drag = this.draft = null;
  }

  private add(event: MouseEvent): void {
    if (event.offsetY < RULER || this.noteUnder(event.offsetX, event.offsetY)) return;
    const pitch = this.pitchAt(event.offsetY);
    const start = Math.round(Math.max(0, this.timeAt(event.offsetX)) * 1000) / 1000;
    const length = 60 / this.chart.tempo / 2; // an eighth note
    const note = noteAt(start, length, pitch, likelyHand(this.host.notes(), pitch, start));
    this.host.change(replaced(this.host.notes(), note, note), note);
  }

  private scroll(event: WheelEvent): void {
    event.preventDefault();
    this.host.seek(this.now + (event.deltaX + event.deltaY) / this.scale);
  }
}
