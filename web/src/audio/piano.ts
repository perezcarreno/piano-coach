import { type Voice, onset } from './tones';

/**
 * The recorded keys the note tones are made from: the Salamander Grand Piano by Alexander Holm (CC BY 3.0),
 * one medium strike for every third key from A0 to C8. `scripts/piano.mjs` puts the files in place.
 */
const PITCHES = Array.from({ length: 30 }, (_, index) => 21 + index * 3);

let loading: Promise<Voice[]> | null = null;

/** Loads the recorded keys once, at the sample rate the note tones are built at. */
export function loadVoices(rate: number): Promise<Voice[]> {
  return (loading ??= Promise.all(PITCHES.map((pitch) => load(pitch, rate))));
}

async function load(pitch: number, rate: number): Promise<Voice> {
  const response = await fetch(`${import.meta.env.BASE_URL}piano/${pitch}.mp3`);
  if (!response.ok) throw new Error(`The piano sound for key ${pitch} could not be loaded`);
  const decoder = new OfflineAudioContext(1, 1, rate); // decoding in it brings the recording to its sample rate
  const recording = await decoder.decodeAudioData(await response.arrayBuffer());
  const mixed = new Float32Array(recording.length);
  for (let channel = 0; channel < recording.numberOfChannels; channel++) {
    const side = recording.getChannelData(channel);
    for (let i = 0; i < mixed.length; i++) mixed[i] += side[i] / recording.numberOfChannels;
  }
  return { pitch, rate, samples: mixed.subarray(onset(mixed, rate)) };
}
