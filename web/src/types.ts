export type Hand = 'left' | 'right';

export interface Note {
  t: number; // seconds from the start of the song
  d: number; // seconds held
  pitch: number; // MIDI number
  name: string;
  hand: Hand;
  velocity: number; // how hard the key is struck, 1 to 127
}

export interface Section {
  start: number;
  end: number;
  label: string;
}

export interface Chart {
  title: string;
  duration: number;
  tempo: number;
  beats: number[];
  division: number;
  notes: Note[];
  sections: Section[];
  edited: boolean;
}

export interface SongSummary {
  id: string;
  title: string;
  duration: number;
  tempo: number;
  notes: number;
  edited: boolean;
}

export interface Job {
  id: string;
  title: string;
  state: 'queued' | 'working' | 'failed';
  stage: string; // what the analysis is doing now
  error: string;
  step: number; // which step that is, from 1. 0 while the song waits for its turn
  steps: number;
  progress: number; // how far along the whole analysis is, from 0 to 1
  remaining: number | null; // seconds left, once the song's length is known
  slow: boolean; // the step is running well past its usual time
}

export interface Library {
  ready: SongSummary[];
  working: Job[];
  speeds: number[];
}
