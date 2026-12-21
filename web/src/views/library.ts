import { api } from '../api';
import { clock } from '../theme';
import type { Job, Library, SongSummary } from '../types';
import { carefulButton, el } from '../ui/dom';

const POLL_MS = 1500;

/** The first screen: the songs you have added, and the place to add more. */
export function mountLibrary(root: HTMLElement): () => void {
  const list = el('div', { class: 'songs' });
  const notice = el('p', { class: 'notice', hidden: true });
  const picker = el('input', { type: 'file', accept: 'audio/*', multiple: true, hidden: true });
  const addButton = el('button', { class: 'primary', type: 'button', onclick: () => picker.click() }, 'Add songs');
  const dropping = el('div', { class: 'dropping', hidden: true }, 'Drop the files to add them');
  let timer = 0;
  let closed = false;

  const say = (message: string) => {
    notice.textContent = message;
    notice.hidden = !message;
  };

  const refresh = async () => {
    window.clearTimeout(timer);
    try {
      const library = await api.library();
      if (closed) return;
      list.replaceChildren(...rows(library, refresh, say));
      if (library.working.some((job) => job.state !== 'failed')) timer = window.setTimeout(refresh, POLL_MS);
    } catch (problem) {
      say(`The library could not be loaded. ${(problem as Error).message}`);
    }
  };

  const add = async (files: Iterable<File>) => {
    say('');
    for (const file of files) {
      try {
        await api.addSong(file);
      } catch (problem) {
        say((problem as Error).message);
      }
    }
    await refresh();
  };

  picker.addEventListener('change', () => {
    void add(picker.files ?? []);
    picker.value = '';
  });
  const over = (event: DragEvent) => {
    event.preventDefault();
    dropping.hidden = event.type !== 'dragover';
  };
  const dropped = (event: DragEvent) => {
    over(event);
    void add(event.dataTransfer?.files ?? []);
  };
  window.addEventListener('dragover', over);
  window.addEventListener('dragleave', over);
  window.addEventListener('drop', dropped);

  root.replaceChildren(
    el(
      'div',
      { class: 'library' },
      el('header', { class: 'masthead' }, el('div', {}, el('h1', {}, 'Piano Coach'), el('p', {}, 'Play along to your own songs.')), addButton),
      picker,
      notice,
      list,
      el('p', { class: 'hint' }, 'You can also drop audio files anywhere on this page. Analysis takes about a minute per song.'),
      dropping,
    ),
  );
  void refresh();

  return () => {
    closed = true;
    window.clearTimeout(timer);
    window.removeEventListener('dragover', over);
    window.removeEventListener('dragleave', over);
    window.removeEventListener('drop', dropped);
  };
}

function rows(library: Library, refresh: () => void, say: (message: string) => void): HTMLElement[] {
  if (!library.ready.length && !library.working.length) {
    return [el('div', { class: 'empty' }, el('h2', {}, 'No songs yet'), el('p', {}, 'Add a song with piano or keyboard in it and Piano Coach will work out the piano part for you to play along to.'))];
  }
  const act = (action: () => Promise<unknown>) => async () => {
    try {
      await action();
    } catch (problem) {
      say((problem as Error).message);
    }
    refresh();
  };
  return [
    ...library.working.map((job) => workingRow(job, act)),
    ...library.ready.map((song) => songRow(song, act)),
  ];
}

type Act = (action: () => Promise<unknown>) => () => Promise<void>;

function workingRow(job: Job, act: Act): HTMLElement {
  if (job.state === 'failed') {
    return el(
      'article',
      { class: 'song failed' },
      el('div', { class: 'song-main' }, el('h2', {}, job.title), el('p', { class: 'meta' }, `Analysis failed: ${job.error}`)),
      el(
        'div',
        { class: 'song-actions' },
        el('button', { class: 'quiet', onclick: act(() => api.analyzeAgain(job.id)) }, 'Try again'),
        el('button', { class: 'quiet', onclick: act(() => api.deleteSong(job.id)) }, 'Remove'),
      ),
    );
  }
  return el(
    'article',
    { class: 'song working' },
    el('div', { class: 'song-main' }, el('h2', {}, job.title), el('p', { class: 'meta' }, job.stage), el('div', { class: 'progress' })),
  );
}

function songRow(song: SongSummary, act: Act): HTMLElement {
  const facts = [clock(song.duration), `${Math.round(song.tempo)} BPM`, `${song.notes} notes`];
  const remove = carefulButton('Delete', 'Click again to delete', () => void act(() => api.deleteSong(song.id))());
  remove.title = 'Removes the analysis and your corrections. The original file stays in the songs folder.';
  return el(
    'article',
    { class: 'song' },
    el(
      'a',
      { class: 'song-main', href: `#/song/${song.id}` },
      el('h2', {}, song.title),
      el('p', { class: 'meta' }, ...facts.map((fact) => el('span', {}, fact)), song.edited && el('span', { class: 'corrected' }, 'Corrected')),
    ),
    el(
      'div',
      { class: 'song-actions' },
      el('a', { class: 'button', href: `#/song/${song.id}` }, 'Play'),
      el('a', { class: 'quiet', href: `#/song/${song.id}/edit` }, 'Fix notes'),
      el('button', { class: 'quiet', title: 'Run note detection again with the current settings', onclick: act(() => api.analyzeAgain(song.id)) }, 'Detect again'),
      remove,
    ),
  );
}
