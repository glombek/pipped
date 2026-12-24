import { Unavailable } from '../challenges/load.ts';
import type { Named } from '../challenges/games.ts';
import { Keep } from '../challenges/store.ts';
import { Brain, engineFile } from '../engine/brain.ts';
import { randomRolls } from '../game/dice.ts';
import { outcome, position, readMatch, type Match, type Outcome } from '../game/match.ts';
import { h } from './dom.ts';
import { Shell, brand, button, deviceStorage, header } from './shell.ts';
import { Table, finished, margin, verdict } from './table.ts';

/** The game to carry on with, if there is one. */
export function unfinished(store: Keep, game: Named): Match | undefined {
  const match = readMatch(store.read(`pipped:${game.type}:current`));
  return match && !outcome(position(match)) ? match : undefined;
}

/** Whole games with ordinary random dice, as many as you like, whoever they're against. */
export abstract class Casual extends Shell {
  protected store = new Keep(deviceStorage());
  protected brain: Brain;
  protected game: Named;
  protected key: string;
  /** What to call White and Red. */
  protected names: [string, string] = ['You', 'The computer'];
  #base: string;

  constructor(root: HTMLElement, base: string, game: Named) {
    super(root);
    this.#base = base;
    this.brain = new Brain(base);
    this.game = game;
    this.key = `pipped:${game.type}`;
  }

  async start(): Promise<void> {
    this.home();
    void engineFile(this.#base).catch(() => undefined);
  }

  protected abstract home(): void;
  /** A new game with the choices last made. */
  protected abstract fresh(): Match;
  /** Shown beside the game's name. */
  protected abstract detail(match: Match): string;
  /** Whether this game asks the computer player for anything. */
  protected abstract needsBrain(match: Match): boolean;
  /** Whether the players sit across from each other. */
  protected opposite(): boolean {
    return false;
  }
  /** Called once, when a game ends. */
  protected ended(_match: Match, _end: Outcome): void {}
  /** Goes under the board once a game has ended, above the dice. */
  protected abstract after(match: Match, end: Outcome): (Node | false | undefined)[];

  protected get current(): Match | undefined {
    return unfinished(this.store, this.game);
  }

  /** Buttons to pick one of a few settings, remembered on the device. */
  protected choice<T extends string>(name: string, label: string, options: Record<T, string>, usual: T, changed: () => void = () => undefined): HTMLElement {
    const buttons = Object.entries<string>(options).map(([value, text]) => {
      const el = h('button', { type: 'button', onclick: () => {
        this.store.write(`${this.key}:${name}`, value);
        press();
        changed();
      } }, text);
      return [value, el] as const;
    });
    const press = () => buttons.forEach(([value, el]) => el.setAttribute('aria-pressed', String(value === this.chosen(name, options, usual))));
    press();
    return h('div', { class: 'tabs', role: 'group', 'aria-label': label }, ...buttons.map(([, el]) => el));
  }

  protected chosen<T extends string>(name: string, options: Record<T, string>, usual: T): T {
    const saved = this.store.read(`${this.key}:${name}`);
    return saved !== null && Object.hasOwn(options, saved) ? (saved as T) : usual;
  }

  protected async play(match: Match): Promise<void> {
    try {
      if (this.needsBrain(match) && !(await this.patiently(this.brain.ready(), 'Getting the computer player ready.'))) return;
      const save = () => {
        this.store.write(`${this.key}:current`, JSON.stringify(match));
        const end = match.ends.length === match.rolls.length && outcome(position(match));
        if (end) this.ended(match, end);
      };
      const table = new Table(match, randomRolls, this.brain, save, this.game.name, this.detail(match), this.opposite());
      const screen = this.show('play', ...table.parts);
      if (await table.run(() => screen !== this.screen)) this.#result(match);
    } catch (error) {
      const offline = error instanceof Unavailable;
      this.show(
        'message',
        brand(),
        h('h1', {}, offline ? 'You’re offline' : 'Something went wrong'),
        h('p', {}, offline
          ? 'The computer player isn’t saved on your device yet. Connect to the internet once and you can play offline from then on.'
          : error instanceof Error ? `${error.message}.` : 'Please try again.'),
        button('Try again', () => void this.play(match)),
      );
    }
  }

  #result(match: Match): void {
    const end = outcome(position(match))!;
    const { board, dice } = finished(match, this.names);
    this.show(
      'review',
      h('div', { class: 'head' }, header(this.game.name, this.detail(match)),
        h('div', { class: 'ending' }, h('h1', {}, verdict(end, this.names)), h('p', { class: 'say' }, margin(end, this.names)))),
      board,
      h('div', { class: 'below' }, ...this.after(match, end).filter((c): c is Node => c instanceof Node), dice),
    );
  }
}
