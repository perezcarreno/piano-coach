const KEY = 'piano-coach';

export interface Settings {
  band: number;
  piano: number;
  tones: number;
  keys: 'elastic' | 'fixed'; // the keyboard follows the keys in use, or shows one stretch that stays put
  from: number | null; // the ends of that stretch, as MIDI pitches. None until they are picked
  to: number | null;
}

const DEFAULTS: Settings = { band: 0.8, piano: 1, tones: 0, keys: 'elastic', from: null, to: null };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
