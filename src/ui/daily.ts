import type { Named } from '../challenges/games.ts';
import { Unavailable, type Index } from '../challenges/load.ts';
import { linkedNumber, type SharedResult } from '../challenges/share.ts';
import { Keep } from '../challenges/store.ts';
import { dayOf, formatDay, localDay, numberOn } from '../core/dates.ts';
import { h } from './dom.ts';
import { DAILY, dayResults, gameLink, nextGame, rivalFor } from '../game/today.ts';
import { Shell, brand, button, deviceStorage, shareAll } from './shell.ts';

/** Where a game finds out what's on, and saves the days ahead for playing offline. */
export interface Source {
  index(): Promise<Index>;
  keepAhead(from: number, last: number): Promise<void>;
}

/** What every daily game has in common: today's round, the earlier ones, and links from friends. */
export abstract class Daily extends Shell {
  protected page: string;
  #type: string;
  #source: Source;
  protected index!: Index;
  protected friend: { number: number; result: SharedResult } | undefined;
  /** What one day's round is called. */
  protected abstract readonly noun: string;

  protected get missing(): string {
    return `This ${this.noun} isn’t saved on your device yet. Connect to the internet once and the next 30 days are saved for playing offline.`;
  }

  constructor(root: HTMLElement, base: string, game: Named, source: Source) {
    super(root);
    this.page = new URL(`${base}${game.type}`, location.href).href;
    this.#type = game.type;
    this.#source = source;
  }

  /** The start screen for a round that's open, or its result once finished. */
  protected abstract enter(number: number): void;
  protected abstract read(fragment: string): SharedResult | undefined;
  /** What the list says about a round: how it ended, or just that it's begun. */
  protected abstract status(number: number): Node | 'begun' | undefined;

  protected get today(): number {
    return numberOn(localDay(), this.index.launch);
  }

  protected dated(number: number): string {
    return `This one is from ${formatDay(dayOf(number, this.index.launch))}.`;
  }

  async start(): Promise<void> {
    try {
      this.index = await this.#source.index();
    } catch (error) {
      return this.problem(error, () => void this.start());
    }
    void this.#source.keepAhead(this.today, this.index.last);
    this.#open();
    addEventListener('hashchange', () => this.#open());
    // Left open overnight, the start screen should offer the new day. A round in progress is left alone.
    let day = this.today;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || this.today === day || this.busy) return;
      day = this.today;
      if (linkedNumber(location.search) === undefined) this.home(day);
      void this.#source.keepAhead(day, this.index.last);
    });
  }

  /** Follows the address: today's round, or the one in a shared link. */
  #open(): void {
    const linked = linkedNumber(location.search);
    const number = linked ?? this.today;
    const result = linked === undefined ? undefined : this.read(location.hash);
    this.friend = result && { number, result };
    this.home(number);
  }

  protected home(number: number): void {
    const { today, noun } = this;
    const { last, launch } = this.index;
    if (number >= 1 && number <= today + 1 && number <= last) return this.enter(number);
    const none = number > last && number <= today + 1;
    this.show(
      'message',
      brand(),
      h('h1', {}, none ? `No new ${noun} yet` : 'Not open yet'),
      h('p', {}, none
        ? `We’ve run out of new ${noun}s for now. If you’re offline, connect to the internet to check for more. Earlier ones are still here to play.`
        : number < 1 ? `The first ${noun} hasn’t opened yet.` : `${capital(noun)} #${number} opens on ${formatDay(dayOf(number, launch))}.`),
      button(`All ${noun}s`, () => this.history()),
    );
  }

  protected history(): void {
    // The shared link has done its job. Reloading from here should give today's round.
    this.friend = undefined;
    if (location.search || location.hash) history.replaceState(null, '', location.pathname);
    const { today, noun } = this;
    const newest = Math.max(0, Math.min(today, this.index.last));
    const rows = Array.from({ length: newest }, (_, i) => {
      const number = newest - i;
      const status = this.status(number);
      return h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => this.home(number) },
        h('span', { class: 'when' }, h('strong', {}, `#${number}`), ` ${number === today ? 'Today' : formatDay(dayOf(number, this.index.launch))}`),
        status instanceof Node ? status : h('strong', {}, status ? 'Carry on' : 'Play')));
    });
    this.show(
      'text',
      brand(),
      h('h1', {}, `All ${noun}s`),
      rows.length > 0 ? h('ul', { class: 'rows' }, ...rows) : h('p', {}, `The first ${noun} hasn’t opened yet.`),
      button('Back to today', () => this.home(today)),
    );
  }

  /** After a finished round: the next of that day's games, then how the day went against a friend, or a way to share it. */
  protected onward(number: number): HTMLElement | false {
    const keep = new Keep(deviceStorage());
    const results = dayResults(deviceStorage(), number);
    const rival = rivalFor(keep, number);
    const next = nextGame(results, this.#type);
    if (next >= 0) {
      const dated = number === this.today ? '' : ` #${number}`;
      return h('a', { class: 'second', href: gameLink(next, number, this.today, rival) }, `Next: ${DAILY[next]!.name}${dated}`);
    }
    return rival ? h('a', { class: 'second', href: `./daily?c=${number}` }, `All 4 games against ${rival.name || 'your friend'}`) : shareAll(keep, number, results);
  }

  protected problem(error: unknown, retry: () => void): void {
    const offline = error instanceof Unavailable;
    this.show(
      'message',
      brand(),
      h('h1', {}, offline ? 'You’re offline' : 'Something went wrong'),
      h('p', {}, offline
        ? this.missing
        : error instanceof Error ? `${error.message}.` : 'Please try again.'),
      button('Try again', retry),
      button(`All ${this.noun}s`, () => (this.index ? this.history() : location.reload()), 'quiet'),
    );
  }
}

export const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);
