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
  stage: string;
  error: string;
}

export interface Library {
  ready: SongSummary[];
  working: Job[];
  speeds: number[];
}
