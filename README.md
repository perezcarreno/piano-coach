# Piano Coach

Play along to your own songs on piano. Add an audio file that has piano or keyboard in it and the
app separates the piano, works out the notes with a hand for each, and shows them falling onto a
3D keyboard.

Everything runs on your own computer. Your songs stay there.

Piano Coach is built from [Bass Coach](https://github.com/perezcarreno/bass-coach) and works the
same way.

## What you need

- [uv](https://docs.astral.sh/uv/), which installs Python 3.11 and the Python packages for you
- [Node.js](https://nodejs.org/) 22.12 or newer
- [ffmpeg](https://ffmpeg.org/) with the rubberband filter, which slows songs down. The Homebrew build
  includes it.

On a Mac with Homebrew:

```bash
brew install uv node ffmpeg
```

It was built and tested on an Apple Silicon Mac. Other computers should work, but the analysis
runs on the processor there and takes longer.

## Set it up

Get the code:

```bash
git clone https://github.com/perezcarreno/piano-coach.git
```

Build the web app. Run this inside the `web` folder:

```bash
npm install && npm run build
```

Start the server. Run this inside the `analysis` folder:

```bash
uv run piano-coach
```

Then open http://127.0.0.1:8771.

The first start takes a while because uv downloads the Python packages, which add up to a few
gigabytes. The first song also takes longer, because the separation model is downloaded once.

## Use it

### Add a song

Drop audio files on the library page, or use **Add songs**. Most formats work, including mp3,
wav, flac and m4a. The page shows which step the analysis is on and about how long is left. On an
Apple Silicon Mac, a four-minute song takes about a minute.

### Play along

Open a song to see the highway. Notes fall toward the keyboard and land on the key to play.

- Blue notes are for the left hand and pink notes are for the right.
- Sharps and flats are drawn hollow, so they stand apart from the natural notes.
- The keys that come next get a glowing outline, so you can place your hand early.
- **Speed** slows the song down to as little as half speed without changing the pitch.
- **Band**, **Piano** and **Note tones** each have their own volume. Turn the piano down to play
  its part yourself, or turn the note tones up to hear the notes the app found.
- **Keys** chooses how much of the keyboard you see. **Elastic** shows only the octaves in use and
  widens ahead of wider passages. **Fixed** always shows the range you pick.
- Loop the section you are in, or drag across the strip at the top to loop any range.

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| Left and Right arrows | Jump back or ahead 5 seconds |
| Home | Go to the start of the song or the loop |
| L | Repeat the section the song is in |
| Esc | Stop repeating |

### Fix notes

The automatic notes are a good start, and some will be wrong. Switch to **Fix notes** to correct
them. Select a note, then:

| Key | What it does |
| --- | --- |
| Up and Down arrows | Move the note a half step (hold Shift for an octave) |
| Left and Right arrows | Move the note earlier or later (hold Shift for bigger steps) |
| H | Give the note to the other hand |
| Delete | Remove the note |
| Cmd or Ctrl + Z | Undo (add Shift to redo) |

Your fixes are saved as you go and kept apart from the automatic notes, so **Back to automatic**
always brings the original chart back.

## Known limits

- It only charts piano or keyboard that is actually played in the recording. Songs without one
  give a poor chart.
- The sustain pedal is not tracked. Notes end when the key is released, so pedaled passages can
  sound short in the note tones.
- Which hand plays a note is an estimate. Use **H** in the fix editor where it guessed wrong.
- Dense mixes are harder to separate than solo piano, so expect more notes to fix.

## Work on the code

The server serves the built app from `web/dist`. After editing anything in `web/src`, run
`npm run build` in `web/` again. For live reload, keep the server running and start `npm run dev`
in `web/`.

Run the tests inside `analysis`:

```bash
uv run pytest
```

And inside `web`:

```bash
npm test
```

Where things live:

- `analysis/piano_coach/` is the Python side: stem separation (Demucs), note detection (Transkun),
  cleanup, hand assignment, section detection and the local server.
- `web/src/` is the app: the library, the highway, the fix editor and the audio engine.
- `web/scripts/piano.mjs` copies the piano sounds for the note tones into the app. It runs
  with every build.
- `songs/` holds the files you add. `library/` holds one folder per analyzed song, including
  your corrections (`edits.json`). Git ignores both folders.

## Contribute

Fork it and make it your own. Issues and pull requests are welcome, and so are forks that take the
idea to another instrument. If you send a pull request, please keep the tests passing and describe
what you changed and why.

## Credits

- [Demucs](https://github.com/adefossez/demucs) separates the piano from the rest of the song.
- [Transkun](https://github.com/Yujia-Yan/Transkun) finds the piano notes.
- [three.js](https://threejs.org/) draws the highway.
- The note tones are recordings of a real piano: the Salamander Grand Piano V3 by Alexander Holm,
  used under the [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) license. They come from
  the `@audio-samples/piano-mp3-velocity8` npm package.

## License

[MIT](LICENSE)
