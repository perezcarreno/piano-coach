import { api } from '../api';
import type { Note } from '../types';
import { type Loop, positionAfter } from './clock';
import { loadVoices } from './piano';
import { type Voice, renderTones } from './tones';

export type Track = 'band' | 'piano' | 'tones';

const TONE_RATE = 32000;

/**
 * Plays one song. The recording arrives as four channels (band left and right, piano left and
 * right) already slowed to the chosen speed, so both parts stay lined up and each has its own
 * volume. All times this class takes and returns are song time, whatever the speed.
 */
export class Engine {
  readonly context = new AudioContext();
  playing = false;
  speed = 100;
  loop: Loop | null = null;
  duration = 0;
  onStop: () => void = () => {};

  private recording: AudioBuffer | null = null;
  private tones: AudioBuffer | null = null;
  private notes: Note[] = [];
  private voices: Voice[] = []; // the recorded piano keys, once they have loaded
  private sources: AudioBufferSourceNode[] = [];
  private startedAt = 0;
  private offset = 0;
  private readonly levels: Record<Track, GainNode>;
  private readonly splitter: ChannelSplitterNode;

  constructor() {
    const { context } = this;
    this.levels = { band: context.createGain(), piano: context.createGain(), tones: context.createGain() };
    this.splitter = context.createChannelSplitter(4);
    const band = context.createChannelMerger(2);
    const piano = context.createChannelMerger(2);
    this.splitter.connect(band, 0, 0);
    this.splitter.connect(band, 1, 1);
    this.splitter.connect(piano, 2, 0);
    this.splitter.connect(piano, 3, 1);
    band.connect(this.levels.band);
    piano.connect(this.levels.piano);
    for (const level of Object.values(this.levels)) level.connect(context.destination);
    void loadVoices(TONE_RATE).then(
      (voices) => {
        this.voices = voices;
        if (this.recording) this.setNotes(this.notes);
      },
      (problem) => console.warn('Note tones are off:', problem),
    );
  }

  /** Loads the recording at a speed (percent). Keeps the position; playback resumes if it was on. */
  async load(songId: string, speed: number, duration: number): Promise<void> {
    const data = await api.audio(songId, speed);
    const recording = await this.context.decodeAudioData(data);
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.recording = recording;
    this.speed = speed;
    this.duration = duration;
    this.tones = null;
    if (wasPlaying) this.play();
  }

  /** Rebuilds the tone track from the notes, for the current speed. It stays silent until the piano sounds have loaded. */
  setNotes(notes: Note[]): void {
    this.notes = notes;
    const samples = renderTones(notes, this.duration, this.speed / 100, TONE_RATE, this.voices);
    const buffer = this.context.createBuffer(1, samples.length, TONE_RATE);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    this.tones = buffer;
    if (this.playing) this.restart();
  }

  setLevel(track: Track, value: number): void {
    this.levels[track].gain.value = value;
  }

  time(): number {
    if (!this.playing) return this.offset;
    const real = this.context.currentTime - this.startedAt - (this.context.outputLatency || 0);
    return positionAfter(this.offset, (real * this.speed) / 100, this.loop, this.duration);
  }

  play(): void {
    if (this.playing || !this.recording) return;
    void this.context.resume();
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    if (this.loop && (this.offset < this.loop.start || this.offset >= this.loop.end)) {
      this.offset = this.loop.start;
    }
    this.sources = [this.start(this.recording, this.splitter)];
    if (this.tones) this.sources.push(this.start(this.tones, this.levels.tones));
    this.sources[0].onended = () => this.finished();
    this.startedAt = this.context.currentTime;
    this.playing = true;
  }

  pause(): void {
    if (!this.playing) return;
    this.offset = this.time();
    this.silence();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(seconds: number): void {
    const wasPlaying = this.playing;
    if (wasPlaying) this.silence();
    this.offset = Math.max(0, Math.min(this.duration - 0.05, seconds));
    if (wasPlaying) this.play();
  }

  setLoop(loop: Loop | null): void {
    const at = this.time();
    this.loop = loop;
    this.seek(loop && (at < loop.start || at >= loop.end) ? loop.start : at);
  }

  dispose(): void {
    this.silence();
    void this.context.close();
  }

  private start(buffer: AudioBuffer, target: AudioNode): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    const stretch = 100 / this.speed; // buffer seconds per song second
    source.buffer = buffer;
    if (this.loop) {
      source.loop = true;
      source.loopStart = this.loop.start * stretch;
      source.loopEnd = this.loop.end * stretch;
    }
    source.connect(target);
    source.start(0, this.offset * stretch);
    return source;
  }

  private restart(): void {
    this.offset = this.time();
    this.silence();
    this.play();
  }

  private silence(): void {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources = [];
    this.playing = false;
  }

  private finished(): void {
    this.silence();
    this.offset = 0;
    this.onStop();
  }
}
