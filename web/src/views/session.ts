import { api } from '../api';
import { usableLoop } from '../audio/clock';
import { Engine, type Track } from '../audio/engine';
import { History } from '../chart/edits';
import { type KeyRange, pickedRange, rangeFor, whiteKeys } from '../highway/layout';
import { Highway } from '../highway/scene';
import { type Settings, loadSettings, saveSettings } from '../settings';
import { HAND_COLORS, clock, keyName } from '../theme';
import type { Chart, Note } from '../types';
import { CHEVRON_LEFT, carefulButton, el, icon } from '../ui/dom';
import { SectionMap } from '../ui/sectionmap';
import { Timeline } from './timeline';

export type Mode = 'play' | 'edit';

const SPEEDS = [50, 60, 70, 80, 90, 100];
const SAVE_DELAY_MS = 700;
const TONE_DELAY_MS = 350;
const SKIP_SECONDS = 5;

/** One song open for playing along or for fixing its notes. Both views share the sound and the position. */
export class Session {
  private readonly engine = new Engine();
  private readonly history: History<Note[]>;
  private readonly settings: Settings = loadSettings();
  private readonly stage = el('div', { class: 'stage' });
  private readonly highwayHost = el('div', { class: 'highway' });
  private readonly timelineCanvas = el('canvas', { class: 'timeline' });
  private readonly mapCanvas = el('canvas', { class: 'map' });
  private readonly timeLabel = el('span', { class: 'time' }, '0:00');
  private readonly playButton = el('button', { class: 'primary play', onclick: () => this.toggle() }, 'Play');
  private readonly sectionButton = el('button', { class: 'button', title: 'Repeat the section the song is in (L)', onclick: () => this.loopSection() });
  private readonly rangeButton = el('button', { class: 'button', title: 'Then drag across the strip to mark the part to repeat', onclick: () => this.pickRange(true) }, 'Loop a range');
  private readonly loopName = el('strong', {});
  private readonly loopRange = el('span', { class: 'range' });
  /** The loop controls show one of three states: choose a loop, mark a range, or the loop that is on. */
  private readonly loopChoices = el('div', { class: 'loop-state' }, this.sectionButton, this.rangeButton);
  private readonly loopMarking = el(
    'div',
    { class: 'loop-state' },
    el('span', { class: 'loop-note' }, 'Drag across the strip to mark the part to repeat.'),
    el('button', { class: 'button', onclick: () => this.pickRange(false) }, 'Cancel'),
  );
  private readonly loopOn = el(
    'div',
    { class: 'loop-state' },
    el('span', { class: 'loop-text' }, this.loopName, this.loopRange),
    el('button', { class: 'button', title: 'Stop repeating (Esc)', onclick: () => this.clearLoop() }, 'Stop loop'),
  );
  private readonly loopBox = el('div', { class: 'loop' }, this.loopChoices, this.loopMarking, this.loopOn);
  private picking = false;
  private sectionShown: string | null = null;
  private readonly status = el('span', { class: 'status' });
  private readonly busy = el('div', { class: 'busy' }, 'Loading the recording');
  private readonly speedButtons = new Map<number, HTMLButtonElement>();
  private readonly modeButtons = new Map<Mode, HTMLButtonElement>();
  private readonly keysButtons = new Map<Settings['keys'], HTMLButtonElement>();
  private readonly fromKey = this.keyPicker('Lowest key shown');
  private readonly toKey = this.keyPicker('Highest key shown');
  private readonly keysGroup = this.buildKeys();
  private readonly editTools: HTMLElement;
  private readonly revertButton: HTMLButtonElement;
  private readonly timeline: Timeline;
  private readonly map: SectionMap;
  private highway: Highway | null = null;
  private highwayStale = false;
  private frameId = 0;
  private lastFrame = performance.now();
  private saveTimer = 0;
  private toneTimer = 0;
  private closed = false;
  private readonly onKey = (event: KeyboardEvent) => this.key(event);

  static async open(root: HTMLElement, songId: string, mode: Mode): Promise<Session> {
    const chart = await api.chart(songId);
    const session = new Session(root, songId, chart, mode);
    await session.loadSpeed(100);
    return session;
  }

  private constructor(root: HTMLElement, private readonly songId: string, private readonly chart: Chart, private mode: Mode) {
    this.history = new History(chart.notes);
    this.timeline = new Timeline(this.timelineCanvas, chart, {
      notes: () => this.history.current,
      change: (notes, selected) => this.change(notes, selected),
      seek: (seconds) => this.engine.seek(seconds),
    });
    this.map = new SectionMap(this.mapCanvas, chart, {
      seek: (seconds) => this.engine.seek(seconds),
      loop: (start, end) => this.setLoop(start, end),
    });
    this.revertButton = carefulButton('Back to automatic', 'Click again to drop your fixes', () => void this.revert());
    this.editTools = this.buildEditTools();
    this.stage.append(this.highwayHost, this.timelineCanvas, this.busy);
    const strip = el('div', { class: 'strip' }, this.loopBox, this.mapCanvas);
    root.replaceChildren(el('div', { class: 'session' }, this.buildTop(), strip, this.stage, this.editTools, this.buildBottom()));

    for (const track of ['band', 'piano', 'tones'] as const) this.engine.setLevel(track, this.settings[track]);
    this.engine.onStop = () => this.showPlaying();
    window.addEventListener('keydown', this.onKey);
    root.addEventListener('click', (event) => {
      // a clicked button keeps the keyboard focus, and Space would press it again instead of playing
      (event.target as HTMLElement).closest('button')?.blur();
    });
    this.showLoop();
    this.showSection(0);
    this.setMode(mode);
    this.frameId = requestAnimationFrame(() => this.frame());
  }

  close(): void {
    this.closed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.toneTimer);
    if (this.saveTimer) void this.save();
    window.removeEventListener('keydown', this.onKey);
    this.highway?.dispose();
    this.engine.dispose();
  }

  private buildTop(): HTMLElement {
    const modes = el('div', { class: 'segmented modes' });
    for (const [mode, text] of [['play', 'Highway'], ['edit', 'Fix notes']] as const) {
      const button = el('button', { onclick: () => this.setMode(mode) }, text);
      this.modeButtons.set(mode, button);
      modes.append(button);
    }
    return el(
      'header',
      { class: 'bar top' },
      el('a', { class: 'back', href: '#/' }, icon(CHEVRON_LEFT), 'Library'),
      el('h1', {}, this.chart.title),
      el('span', { class: 'tempo' }, `${Math.round(this.chart.tempo)} BPM`),
      el('span', { class: 'spacer' }),
      this.buildLegend(),
      modes,
    );
  }

  /** Says which color is which hand, and that a hollow note is a sharp or flat. */
  private buildLegend(): HTMLElement {
    const hand = (name: 'left' | 'right', text: string) => el('span', { class: 'hand', style: `--hand:${HAND_COLORS[name]}` }, text);
    return el('div', { class: 'hands' }, hand('left', 'Left hand'), hand('right', 'Right hand'), el('span', { class: 'hand sharp' }, 'Sharps and flats'));
  }

  private buildBottom(): HTMLElement {
    const speeds = el('div', { class: 'segmented' });
    for (const speed of SPEEDS) {
      const button = el('button', { onclick: () => void this.loadSpeed(speed) }, `${speed}%`);
      this.speedButtons.set(speed, button);
      speeds.append(button);
    }
    return el(
      'footer',
      { class: 'bar bottom' },
      el('div', { class: 'group' }, this.playButton, this.timeLabel),
      el('div', { class: 'group' }, el('span', { class: 'label' }, 'Speed'), speeds),
      this.keysGroup,
      el(
        'div',
        { class: 'group mix' },
        el('span', { class: 'label' }, 'Volume'),
        this.slider('band', 'Band', 1.5),
        this.slider('piano', 'Piano', 2),
        this.slider('tones', 'Note tones', 1.5),
      ),
    );
  }

  /** The choice of which keys the highway shows: the ones in use, or one stretch picked by hand. */
  private buildKeys(): HTMLElement {
    const modes = el('div', { class: 'segmented' });
    const choices: [Settings['keys'], string, string][] = [
      ['elastic', 'Elastic', 'Shows the keys in use, and makes room before the music moves lower or higher'],
      ['fixed', 'Fixed', 'Always shows the same keys, from one you pick to another'],
    ];
    for (const [keys, text, title] of choices) {
      const button = el('button', { title, onclick: () => this.setKeys({ keys }) }, text);
      this.keysButtons.set(keys, button);
      modes.append(button);
    }
    const picked = () => this.setKeys({ keys: 'fixed', from: Number(this.fromKey.value), to: Number(this.toKey.value) });
    this.fromKey.addEventListener('change', picked);
    this.toKey.addEventListener('change', picked);
    return el('div', { class: 'group keys-shown' }, el('span', { class: 'label' }, 'Keys'), modes, this.fromKey, el('span', { class: 'label to' }, 'to'), this.toKey);
  }

  private keyPicker(title: string): HTMLSelectElement {
    return el('select', { class: 'key-pick', title, 'aria-label': title }, ...whiteKeys().map((pitch) => el('option', { value: String(pitch) }, keyName(pitch))));
  }

  /** The stretch of keyboard that stays put: the one picked, or every octave the song uses until one is. */
  private fixedKeys(): KeyRange {
    const whole = rangeFor(this.history.current);
    return pickedRange(this.settings.from ?? whole.lo, this.settings.to ?? whole.hi);
  }

  private setKeys(change: Partial<Settings>): void {
    Object.assign(this.settings, change);
    saveSettings(this.settings);
    this.showKeys();
  }

  private showKeys(): void {
    const fixed = this.settings.keys === 'fixed';
    const range = this.fixedKeys();
    this.keysButtons.forEach((button, keys) => button.classList.toggle('on', keys === this.settings.keys));
    this.fromKey.value = String(range.lo);
    this.toKey.value = String(range.hi);
    this.fromKey.disabled = this.toKey.disabled = !fixed;
    this.keysGroup.classList.toggle('picking', fixed);
    this.highway?.setKeys(fixed ? range : null);
  }

  private slider(track: Track, text: string, most: number): HTMLElement {
    const input = el('input', { type: 'range', min: '0', max: String(most), step: '0.01', value: String(this.settings[track]) });
    input.addEventListener('input', () => {
      this.settings[track] = Number(input.value);
      this.engine.setLevel(track, this.settings[track]);
      saveSettings(this.settings);
    });
    return el('label', { class: 'slider' }, el('span', {}, text), input);
  }

  private buildEditTools(): HTMLElement {
    const keys: [string[], string][] = [
      [['↑', '↓'], 'key'],
      [['Shift', '↑', '↓'], 'octave'],
      [['←', '→'], 'nudge'],
      [['H'], 'hand'],
      [['Delete'], 'remove'],
      [['⌘', 'Z'], 'undo'],
    ];
    return el(
      'div',
      { class: 'edit-tools' },
      el(
        'div',
        { class: 'help' },
        el('p', {}, 'Click a note to select it. Drag to move, pull its right end to resize. Double-click a row to add a note.'),
        el('ul', { class: 'keys' }, ...keys.map(([caps, what]) => el('li', {}, ...caps.map((cap) => el('kbd', {}, cap)), what))),
      ),
      this.status,
      el(
        'div',
        { class: 'edit-actions' },
        el('button', { class: 'button', onclick: () => this.timeline.zoomBy(-1) }, 'Zoom out'),
        el('button', { class: 'button', onclick: () => this.timeline.zoomBy(1) }, 'Zoom in'),
        this.revertButton,
      ),
    );
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.stage.dataset.mode = mode;
    this.editTools.hidden = mode !== 'edit';
    this.modeButtons.forEach((button, each) => button.classList.toggle('on', each === mode));
    history.replaceState(null, '', mode === 'edit' ? `#/song/${this.songId}/edit` : `#/song/${this.songId}`);
    this.revertButton.hidden = !this.chart.edited;
    this.keysGroup.hidden = mode !== 'play';
    if (mode !== 'play') return;
    if (!this.highway) {
      this.highway = new Highway(this.highwayHost, this.chart);
      this.highwayStale = true;
    }
    if (this.highwayStale) this.highway.setNotes(this.history.current);
    this.highwayStale = false;
    this.showKeys();
  }

  private async loadSpeed(speed: number): Promise<void> {
    this.busy.textContent = speed === 100 ? 'Loading the recording' : `Slowing the recording to ${speed}%`;
    this.busy.hidden = false;
    try {
      await this.engine.load(this.songId, speed, this.chart.duration);
      if (this.closed) return;
      this.engine.setNotes(this.history.current);
      this.speedButtons.forEach((button, each) => button.classList.toggle('on', each === speed));
      this.busy.hidden = true;
    } catch (problem) {
      this.busy.textContent = (problem as Error).message;
    }
  }

  private frame(): void {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const time = this.engine.time();
    if (this.mode === 'play') this.highway?.frame(time, seconds);
    else this.timeline.draw(time);
    this.map.draw(time, this.engine.loop);
    this.showSection(time);
    this.timeLabel.textContent = `${clock(time)} / ${clock(this.chart.duration)}`;
    this.frameId = requestAnimationFrame(() => this.frame());
  }

  private toggle(): void {
    this.engine.toggle();
    this.showPlaying();
  }

  private showPlaying(): void {
    this.playButton.textContent = this.engine.playing ? 'Pause' : 'Play';
    this.playButton.classList.toggle('on', this.engine.playing);
  }

  private setLoop(start: number, end: number): void {
    this.engine.setLoop(usableLoop(start, end, this.chart.duration));
    this.pickRange(false);
    this.showLoop();
  }

  private clearLoop(): void {
    this.engine.setLoop(null);
    this.pickRange(false);
    this.showLoop();
  }

  private loopSection(): void {
    const section = this.map.sectionAt(this.engine.time());
    if (section) this.setLoop(section.start, section.end);
  }

  /** Turns on picking: the next drag across the section strip marks the part to repeat. */
  private pickRange(on: boolean): void {
    this.picking = on;
    this.map.pickRange(on);
    this.showLoop();
  }

  /** Says plainly whether a loop is on, and which part it repeats. */
  private showLoop(): void {
    const { loop } = this.engine;
    const on = Boolean(loop) && !this.picking;
    this.loopMarking.hidden = !this.picking;
    this.loopOn.hidden = !on;
    this.loopChoices.hidden = on || this.picking;
    this.loopBox.classList.toggle('on', on);
    if (!loop) return;
    const section = this.chart.sections.find((each) => Math.abs(each.start - loop.start) < 0.01 && Math.abs(each.end - loop.end) < 0.01);
    this.loopName.textContent = section ? `Looping section ${section.label}` : 'Looping a range';
    this.loopRange.textContent = `${clock(loop.start)} to ${clock(loop.end)}`;
  }

  /** Names the section the song is in on its loop button. */
  private showSection(time: number): void {
    const label = this.map.sectionAt(time)?.label ?? '';
    if (label === this.sectionShown) return;
    this.sectionShown = label;
    this.sectionButton.hidden = !label;
    this.sectionButton.textContent = `Loop section ${label}`;
  }

  /** Takes a new version of the notes from the editor, then saves it and refreshes everything that shows notes. */
  private change(notes: Note[], selected: Note | null): void {
    this.history.push(notes);
    this.timeline.selected = selected;
    this.afterChange();
  }

  private afterChange(): void {
    this.chart.edited = true;
    this.revertButton.hidden = false;
    this.highwayStale = true;
    this.map.setNotes(this.history.current);
    this.status.textContent = 'Saving';
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), SAVE_DELAY_MS);
    window.clearTimeout(this.toneTimer);
    this.toneTimer = window.setTimeout(() => this.engine.setNotes(this.history.current), TONE_DELAY_MS);
  }

  private async save(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    try {
      await api.saveNotes(this.songId, this.history.current);
      this.status.textContent = 'Saved';
    } catch (problem) {
      this.status.textContent = `Not saved: ${(problem as Error).message}`;
    }
  }

  private async revert(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    const chart = await api.discardNotes(this.songId);
    this.history.reset(chart.notes);
    this.timeline.selected = null;
    this.chart.edited = false;
    this.revertButton.hidden = true;
    this.highwayStale = true;
    this.map.setNotes(chart.notes);
    this.engine.setNotes(chart.notes);
    this.status.textContent = 'Back to the automatic notes';
  }

  private step(direction: 'undo' | 'redo'): void {
    if (!this.history[direction]()) return;
    this.timeline.selected = null;
    this.afterChange();
  }

  private key(event: KeyboardEvent): void {
    const typing = event.target instanceof HTMLInputElement && event.target.type !== 'range';
    if (typing) return;
    if (this.mode === 'edit' && this.editKey(event)) {
      event.preventDefault();
      return;
    }
    const actions: Record<string, () => void> = {
      Space: () => this.toggle(),
      ArrowLeft: () => this.engine.seek(this.engine.time() - SKIP_SECONDS),
      ArrowRight: () => this.engine.seek(this.engine.time() + SKIP_SECONDS),
      Home: () => this.engine.seek(this.engine.loop?.start ?? 0),
      KeyL: () => this.loopSection(),
      Escape: () => this.clearLoop(),
    };
    const action = !event.metaKey && !event.ctrlKey ? actions[event.code] : undefined;
    if (!action) return;
    event.preventDefault();
    action();
  }

  /** Keys that act on the selected note. Returns false when the key is not an editing key right now. */
  private editKey(event: KeyboardEvent): boolean {
    const command = event.metaKey || event.ctrlKey;
    if (command && event.code === 'KeyZ') {
      this.step(event.shiftKey ? 'redo' : 'undo');
      return true;
    }
    if (command || !this.timeline.selected) return false;
    const nudge = event.shiftKey ? 0.05 : 0.01;
    const actions: Record<string, () => void> = {
      ArrowUp: () => this.timeline.transpose(event.shiftKey ? 12 : 1),
      ArrowDown: () => this.timeline.transpose(event.shiftKey ? -12 : -1),
      ArrowLeft: () => this.timeline.nudge(-nudge),
      ArrowRight: () => this.timeline.nudge(nudge),
      KeyH: () => this.timeline.swapHand(),
      Delete: () => this.timeline.remove(),
      Backspace: () => this.timeline.remove(),
      Escape: () => (this.timeline.selected = null),
    };
    actions[event.code]?.();
    return event.code in actions;
  }
}
