# Piano Coach

Play along to your own songs on piano. Add an audio file that has piano or keyboard in it and the
app separates the piano, works out the notes with a hand for each, and shows them falling onto a
3D keyboard.

It is built from Bass Coach and works the same way.

## Run it

```bash
cd analysis && uv run piano-coach
```

Then open http://127.0.0.1:8771.

The first song takes longer, because the separation model is downloaded once.

## Change the web app

The server serves the built app from `web/dist`. After editing anything in `web/src`:

```bash
cd web && npm run build
```

For live reload while working on the web app, keep the server running and start `npm run dev` in `web/`.

## Tests

```bash
cd analysis && uv run pytest
```

```bash
cd web && npm test
```

## Where things live

- `analysis/piano_coach/` is the Python side: stem separation (Demucs), note detection (Transkun),
  cleanup, hand assignment, section detection and the local server.
- `web/src/` is the app: the library, the highway, the fix editor and the audio engine.
- `web/scripts/piano.mjs` copies the piano sounds for the note tones into the app. It runs
  with every build.
- `songs/` holds the files you add. `library/` holds one folder per analyzed song, including
  your corrections (`edits.json`), which are kept apart from the automatic notes.

## Credits

The note tones are recordings of a real piano: the Salamander Grand Piano V3 by Alexander Holm,
used under the [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) license. They come from
the `@audio-samples/piano-mp3-velocity8` npm package.
