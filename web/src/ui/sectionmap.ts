import type { Loop } from '../audio/clock';
import { BRASS, PAPER } from '../theme';
import type { Chart, Note } from '../types';
import { fitCanvas } from './dom';

const SECTION_TINTS = ['#6b4a34', '#3f5f58', '#5c4a66', '#6a5a2e', '#4a5670', '#66413f'];
const DRAG_PIXELS = 6;
const BIN_SECONDS = 1;

export interface MapActions {
  seek(seconds: number): void;
  loop(start: number, end: number): void;
}

/** What a press and release on the map means. A drag only makes a loop while the player is picking a range. */
export function gesture(pressed: number, released: number, picking: boolean, dragSeconds: number): { loop: Loop } | { seek: number } | null {
  if (!picking) return { seek: released };
  if (Math.abs(released - pressed) < dragSeconds) return null;
  return { loop: { start: Math.min(pressed, released), end: Math.max(pressed, released) } };
}

/** A strip across the top showing the sections of the song, how busy the piano is, and where you are. */
export class SectionMap {
  private notes: Note[] = [];
  private density: number[] = [];
  private pressed: number | null = null;
  private dragged: number | null = null;
  private picking = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly chart: Chart, private readonly actions: MapActions) {
    canvas.addEventListener('pointerdown', (event) => this.press(event));
    canvas.addEventListener('pointermove', (event) => this.move(event));
    canvas.addEventListener('pointerup', (event) => this.release(event));
    canvas.addEventListener('dblclick', (event) => this.loopSection(this.timeAt(event)));
    this.setNotes(chart.notes);
  }

  setNotes(notes: Note[]): void {
    this.notes = notes;
    this.density = new Array(Math.ceil(this.chart.duration / BIN_SECONDS)).fill(0);
    for (const note of this.notes) this.density[Math.min(this.density.length - 1, Math.floor(note.t / BIN_SECONDS))]++;
  }

  /** While picking, a drag across the map marks the part to loop. Otherwise a click only moves the position. */
  pickRange(on: boolean): void {
    this.picking = on;
    this.canvas.classList.toggle('picking', on);
  }

  sectionAt(seconds: number) {
    return this.chart.sections.find((section) => seconds >= section.start && seconds < section.end) ?? null;
  }

  draw(time: number, loop: Loop | null): void {
    const { width, height, pen } = fitCanvas(this.canvas);
    const x = (seconds: number) => (seconds / this.chart.duration) * width;
    pen.clearRect(0, 0, width, height);
    this.drawSections(pen, x, height);
    this.drawDensity(pen, x, height);
    const range = this.draft() ?? loop;
    if (range) {
      pen.fillStyle = 'rgba(10,8,7,0.66)'; // everything outside the loop goes dark
      pen.fillRect(0, 0, x(range.start), height);
      pen.fillRect(x(range.end), 0, width - x(range.end), height);
      pen.fillStyle = BRASS;
      pen.fillRect(x(range.start), 0, 3, height);
      pen.fillRect(x(range.end) - 3, 0, 3, height);
      pen.fillRect(x(range.start), 0, x(range.end) - x(range.start), 2);
      pen.fillRect(x(range.start), height - 2, x(range.end) - x(range.start), 2);
    }
    pen.fillStyle = PAPER;
    pen.fillRect(Math.round(x(time)) - 1, 0, 2, height);
  }

  private drawSections(pen: CanvasRenderingContext2D, x: (seconds: number) => number, height: number): void {
    pen.font = '600 12px "Instrument Sans Variable", sans-serif';
    pen.textBaseline = 'top';
    for (const section of this.chart.sections) {
      const kind = section.label.charCodeAt(0) - 65;
      const left = x(section.start);
      pen.fillStyle = SECTION_TINTS[kind % SECTION_TINTS.length];
      pen.fillRect(left + 1, 0, x(section.end) - left - 2, height);
      pen.fillStyle = 'rgba(239,230,216,0.75)';
      pen.fillText(section.label, left + 7, 5);
    }
  }

  private drawDensity(pen: CanvasRenderingContext2D, x: (seconds: number) => number, height: number): void {
    const busiest = Math.max(1, ...this.density);
    pen.fillStyle = 'rgba(239,230,216,0.5)';
    this.density.forEach((count, bin) => {
      const tall = (count / busiest) * (height - 20);
      pen.fillRect(x(bin * BIN_SECONDS) + 0.5, height - tall, Math.max(1, x(BIN_SECONDS) - 1), tall);
    });
  }

  private timeAt(event: MouseEvent): number {
    const box = this.canvas.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    return Math.max(0, Math.min(1, share)) * this.chart.duration;
  }

  private dragSeconds(): number {
    return (DRAG_PIXELS / Math.max(1, this.canvas.clientWidth)) * this.chart.duration;
  }

  /** The range being dragged out right now, if any. */
  private draft(): Loop | null {
    if (this.pressed === null || this.dragged === null) return null;
    const move = gesture(this.pressed, this.dragged, this.picking, this.dragSeconds());
    return move && 'loop' in move ? move.loop : null;
  }

  private press(event: PointerEvent): void {
    this.canvas.setPointerCapture(event.pointerId);
    this.pressed = this.dragged = this.timeAt(event);
  }

  private move(event: PointerEvent): void {
    if (this.pressed !== null) this.dragged = this.timeAt(event);
  }

  private release(event: PointerEvent): void {
    if (this.pressed === null) return;
    const move = gesture(this.pressed, this.timeAt(event), this.picking, this.dragSeconds());
    this.pressed = this.dragged = null;
    if (!move) return;
    if ('loop' in move) this.actions.loop(move.loop.start, move.loop.end);
    else this.actions.seek(move.seek);
  }

  private loopSection(seconds: number): void {
    const section = this.sectionAt(seconds);
    if (section) this.actions.loop(section.start, section.end);
  }
}
