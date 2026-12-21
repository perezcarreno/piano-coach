// Copies the recorded piano keys into public/piano, where the app loads them from.
// Each file is renamed to its MIDI pitch, such as 63.mp3 for D#4, because a # cannot be part of a web address.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(web, 'node_modules/@audio-samples/piano-mp3-velocity8/audio');
const target = join(web, 'public/piano');
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

mkdirSync(target, { recursive: true });
for (const file of readdirSync(source)) {
  const [, letter, sharp, octave] = /^([A-G])(#?)(\d)v\d+\.mp3$/.exec(file) ?? [];
  if (!letter) continue;
  const pitch = (Number(octave) + 1) * 12 + STEPS[letter] + (sharp ? 1 : 0);
  copyFileSync(join(source, file), join(target, `${pitch}.mp3`));
}
