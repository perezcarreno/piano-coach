import '@fontsource-variable/instrument-sans';
import '@fontsource/dm-mono/500.css';
import './styles.css';
import { el } from './ui/dom';
import { mountLibrary } from './views/library';
import { type Mode, Session } from './views/session';

const root = document.getElementById('app')!;
let leave: () => void = () => {};
let visit = 0;

/** Shows the screen the address asks for: the library, or one song in play or edit mode. */
async function route(): Promise<void> {
  const mine = ++visit;
  leave();
  leave = () => {};
  const [, page, songId, mode] = location.hash.split('/');
  if (page !== 'song' || !songId) {
    leave = mountLibrary(root);
    return;
  }
  root.replaceChildren(el('p', { class: 'opening' }, 'Opening the song'));
  try {
    const session = await Session.open(root, songId, (mode === 'edit' ? 'edit' : 'play') satisfies Mode);
    if (mine === visit) leave = () => session.close();
    else session.close();
  } catch (problem) {
    root.replaceChildren(el('p', { class: 'opening' }, `${(problem as Error).message}. `, el('a', { href: '#/' }, 'Back to the library')));
  }
}

async function start(): Promise<void> {
  // The note labels are drawn onto canvases, which cannot wait for a font the way text on the page does.
  await Promise.all([
    document.fonts.load('500 40px "DM Mono"'),
    document.fonts.load('600 20px "Instrument Sans Variable"'),
  ]).catch(() => undefined);
  window.addEventListener('hashchange', () => void route());
  void route();
}

void start();
