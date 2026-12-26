import { MAX_NAME, cleanName } from '../challenges/share.ts';
import type { Keep } from '../challenges/store.ts';
import { SCORING, type Lines, type Mark } from '../core/scoring.ts';
import { allDone, shareDay } from '../game/today.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';

/** Anything that fills the page: a game, or the list of games. */
export abstract class Shell {
  #root: HTMLElement;
  /** Raised whenever a new screen replaces the old one, so late animations know to stop. */
  protected screen = 0;
  /** True while leaving would interrupt a round. The update prompt waits for it. */
  busy = false;
  onScreen: () => void = () => undefined;

  constructor(root: HTMLElement) {
    this.#root = root;
  }

  abstract start(): Promise<void>;

  protected show(name: string, ...content: (Node | false | undefined)[]): number {
    this.#root.dataset.screen = name;
    this.#root.replaceChildren(...content.filter((c): c is Node => c instanceof Node));
    scrollTo(0, 0);
    const heading = this.#root.querySelector<HTMLElement>('h1');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
    this.busy = name === 'play';
    this.onScreen();
    return ++this.screen;
  }

  /** Waits, saying so if it takes long enough to look like nothing happened. False if the player has moved on. */
  protected async patiently(work: Promise<void>, words: string): Promise<boolean> {
    let at = this.screen;
    this.busy = true;
    const slow = setTimeout(() => {
      if (at === this.screen) at = this.show('message', brand(), h('h1', {}, 'One moment'), h('p', { role: 'status' }, words));
    }, 250);
    try {
      await work;
    } finally {
      clearTimeout(slow);
    }
    return at === this.screen;
  }
}

export const percent = (thousandths: number): string => `${(thousandths / 10).toFixed(1)}%`;

/** A chance of winning, in thousandths, with what it belongs to. */
export function winBar(label: string, move: string, win: number, kind: Mark): HTMLElement {
  const fill = h('div', { class: `fill ${kind}` });
  fill.style.width = percent(win);
  return h('div', {}, h('p', { class: 'bar-label' }, h('span', {}, `${label} `, h('strong', {}, move)), h('strong', {}, percent(win))), h('div', { class: 'bar' }, fill));
}

/** At the top of every screen, and the way back to the list of games. */
export const brand = () => h('p', { class: 'brand' }, h('a', { href: './' }, draw.backIcon(), h('strong', {}, 'Pipped'), h('span', {}, 'daily backgammon')));

/** For every game's help. */
export const tapping = () =>
  h('p', {}, 'Checkers with a blue ring can move. Tap one, then tap where it should go. Yellow places take one die, and pink ones take more, with a dot for each. A double is played four times.');

export const header = (name: string, detail: string | Node) =>
  h('header', {}, brand(), h('div', { class: 'title' }, h('span', { class: 'game' }, name), h('span', { class: 'number' }, detail)));

export const button = (text: string, onclick: () => void, kind = 'main') => h('button', { type: 'button', class: kind, onclick }, text);

/** `cost` puts a loss in words. */
export function marksKey({ bestUpTo, smallUpTo, blunderUpTo }: Lines = SCORING, cost = (loss: number) => `${loss / 1000} points a game`): HTMLElement {
  const { marks } = SCORING;
  const row = (kind: Mark, detail: string) =>
    h('li', {}, draw.mark(kind), h('div', {}, h('strong', {}, marks[kind].label), h('span', {}, detail)));
  return h('ul', { class: 'key' },
    row('best', `Or as good as: within ${cost(bestUpTo)}`),
    row('small', `Costs up to ${cost(smallUpTo)}`),
    row('blunder', `Costs up to ${cost(blunderUpTo)}`),
    row('big', 'Costs more than that'));
}

export function deviceStorage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined; // Blocked by the browser. Results last until the app closes.
  }
}

/** A share button, and the place where it says what happened. */
function shareButton(text: string, kind: string, message: () => string): HTMLElement[] {
  const said = h('p', { class: 'fine', 'aria-live': 'polite' });
  const share = async () => {
    const words = message();
    if (navigator.share) {
      try {
        return await navigator.share({ text: words });
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(words);
      said.textContent = 'Copied. Paste it to a friend.';
    } catch {
      const box = h('textarea', { readonly: true, rows: 6, 'aria-label': 'Your result to copy' });
      box.value = words;
      said.replaceChildren('Copy this:', box);
      box.select();
    }
  };
  return [h('button', { type: 'button', class: kind, onclick: () => void share() }, draw.shareIcon(), text), said];
}

/** The name box and share button. `message` gets the player's name. */
export function sharing(store: Keep, text: string, message: (name: string) => string): HTMLElement {
  const name = h('input', { id: 'name', type: 'text', maxlength: MAX_NAME, autocomplete: 'given-name', value: store.name, placeholder: 'Optional' });
  name.addEventListener('change', () => (store.name = cleanName(name.value)));
  return h('div', { class: 'sharing' },
    h('label', { for: 'name' }, 'Your name, for friends'), name,
    ...shareButton(text, 'main', () => message(cleanName(name.value))));
}

/** Shares a whole day's games in one message, once they're all finished. Uses the name given before, if any. */
export function shareAll(store: Keep, number: number, results: (number[] | undefined)[]): HTMLElement | false {
  return allDone(results) && h('div', { class: 'sharing' },
    ...shareButton('Share all 4 daily games', 'second', () => shareDay(number, { results, name: store.name }, new URL('./daily', location.href).href)));
}
