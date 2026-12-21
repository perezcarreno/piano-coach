# Piano Coach

Learn piano parts by playing along to songs you already know. Add an audio file that has piano or
keyboard in it and Piano Coach separates the piano from the mix, works out every note with a hand
for each, and shows the notes falling onto a 3D keyboard. The keys that come next glow, so you can
place your hands early.

![The note highway, with notes falling onto the keyboard](docs/highway.jpg)

Piano Coach runs on your own computer. Your songs stay there and nothing is uploaded.

It is the piano sibling of [Bass Coach](https://github.com/perezcarreno/bass-coach) and works the
same way.

## What you get

- **Automatic transcription.** Any song with piano or keyboard that you have as an audio file
  works. You don't need sheet music or MIDI.
- **A hand for every note.** Left-hand notes are blue and right-hand notes are pink. Sharps and
  flats are drawn hollow, so they stand apart from the natural notes.
- **Keys that light up early.** The next keys to play get a glowing outline before the notes
  arrive.
- **A keyboard that fits the song.** In Elastic mode the view shows only the octaves in use and
  widens ahead of wider passages. Fixed mode always shows the range you pick.
- **Practice tools.** Slow the song down to as little as 50% without changing its pitch, loop a
  section or any range you drag, and set the volume of the band, the piano and the note tones on
  their own sliders.
- **A section map.** The song is split into parts (A, B, C) so you can jump around and loop one.
- **A fix editor.** When the transcription gets a note wrong, you can move it, resize it, give it
  to the other hand, delete it or add a new one. Your fixes are saved apart from the automatic
  notes, so you can always go back.

![The fix editor, a piano roll with one row per key](docs/fix-notes.jpg)

## What you need

- **A Mac with Apple Silicon** is what this was built and tested on. The analysis runs on the
  Apple GPU and falls back to the CPU elsewhere, so Linux and Windows may work but are untested
  and will be slower.
- **[uv](https://docs.astral.sh/uv/)**, which installs Python 3.11 and the Python packages for you.
- **Node.js** 22.12 or newer.
- **ffmpeg** with the rubberband filter. The Homebrew build has it: `brew install ffmpeg`.

## Set it up

```bash
git clone https://github.com/perezcarreno/piano-coach.git
cd piano-coach/web
npm install
npm run build
cd ../analysis
uv run piano-coach
```

Then open http://127.0.0.1:8771.

The first start is slow: uv installs PyTorch and the other packages, and the page can take a
couple of minutes to answer. Later starts take a few seconds. The first song you add also
downloads the stem separation model, which is about 55 MB. After that, a four-minute song takes
about a minute to analyze on an M1 Max.

## Use it

1. Click **Add songs**, or drop audio files anywhere on the page. MP3, FLAC, WAV, M4A, AAC, OGG,
   Opus, AIFF and WMA files work. While a song is analyzed, the page shows the step it is on and
   about how long is left.
2. When the analysis finishes, click **Play** on the song.
3. Press **Play** and follow the notes. Each one lands on the key to play, and its length shows
   how long to hold it.
4. Under **Keys**, choose **Elastic** to let the keyboard follow the music, or **Fixed** to pick
   the lowest and highest key yourself.

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| ← → | Jump back or ahead 5 seconds |
| Home | Go to the start |
| L | Loop the section you're in |
| Esc | Stop the loop |

To loop part of a song, click **Loop section** for the part that's playing, or click
**Loop a range** and drag across the section strip.

To correct the notes, switch to **Fix notes**. The keys for the editor are listed on that screen.
If a chart came out badly, **Detect again** on the library page runs the note detection once more
without separating the song again.

## Good to know

- It charts only the piano or keyboard that is actually played in the recording. It does not
  arrange other instruments for piano, and a song without piano gives a poor chart.
- The transcription is good and it's still a guess. Fast runs, soft notes and busy mixes are where
  it slips most often, which is what the fix editor is for.
- Which hand plays a note is an estimate based on reach. Press **H** in the fix editor where it
  guessed wrong.
- The sustain pedal is not tracked. Notes end when the key is released, so pedaled passages can
  sound short in the note tones.
- It's a play-along tool. It doesn't listen to your playing or keep score.
- The server only answers on your own computer (127.0.0.1) and has no login.
- The repo ships no music. Add only audio you have the right to use.

## How it works

1. ffmpeg decodes the song, and [Demucs](https://github.com/adefossez/demucs) (`htdemucs_6s`)
   splits it into piano, drums, bass, guitar, vocals and everything else.
2. [Transkun](https://github.com/Yujia-Yan/Transkun) listens to the piano stem and reports every
   key press with its start, length, pitch and loudness.
3. A light cleanup pass removes faint blips that leaked in from other instruments and joins key
   presses that were reported twice. Timing is left as played.
4. One split point moves along the keyboard through the song to choose a hand for each note, so
   that neither hand has to stretch past its reach.
5. Beats come from the drum stem and the sections from the full mix.
6. The browser mixes the band and the piano live with WebAudio, and [Three.js](https://threejs.org)
   draws the highway. Slowed-down versions are made by ffmpeg the first time you ask for a speed.
7. The note tones are real piano recordings, shifted to the pitch of each note.

## Work on it

The server serves the built app from `web/dist`. After editing anything in `web/src`:

```bash
cd web && npm run build
```

For live reload, keep the server running and start `npm run dev` in `web/`.

Run the tests with:

```bash
cd analysis && uv run pytest
```

```bash
cd web && npm test
```

Where things live:

- `analysis/piano_coach/` is the Python side: stem separation, note detection, cleanup, hand
  assignment, section detection and the local server.
- `web/src/` is the app: the library, the highway, the fix editor and the audio engine.
- `web/scripts/piano.mjs` copies the piano sounds for the note tones into the app. It runs with
  every build.
- `songs/` holds the files you add. `library/` holds one folder per analyzed song, including your
  corrections (`edits.json`). Both are ignored by git.

## Make it your own

Fork it and change whatever you like. Sustain pedal marks, fingering numbers, a different look for
the highway, scoring from a MIDI keyboard and other instruments are all open ground. The colors
live in `web/src/theme.ts` and at the top of `web/src/styles.css`, which makes a new look a quick
first change.

If you build something, open an issue or a pull request and share it. Bug reports are welcome
too, and a short description of the song part that went wrong helps a lot.

## Credits

Piano Coach stands on [Demucs](https://github.com/adefossez/demucs),
[Transkun](https://github.com/Yujia-Yan/Transkun), [librosa](https://librosa.org),
[PyTorch](https://pytorch.org), [FastAPI](https://fastapi.tiangolo.com),
[Three.js](https://threejs.org) and [Vite](https://vite.dev). The typefaces are Instrument Sans and
DM Mono.

The note tones are recordings of the Salamander Grand Piano V3 by Alexander Holm, used under the
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) license. They come from the
`@audio-samples/piano-mp3-velocity8` npm package.

## License

[MIT](LICENSE)
