const KEY = 'piano-coach';

export interface Settings {
  band: number;
  piano: number;
  tones: number;
}

const DEFAULTS: Settings = { band: 0.8, piano: 1, tones: 0 };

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
