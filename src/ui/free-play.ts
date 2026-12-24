import { Unavailable } from '../challenges/load.ts';
import { FREE_PLAY as GAME } from '../challenges/games.ts';
import { Keep } from '../challenges/store.ts';
import { localDay } from '../core/dates.ts';
import { Brain, engineFile } from '../engine/brain.ts';
import { LEVELS, type Level } from '../engine/player.ts';
import { randomRolls } from '../game/dice.ts';
import { begin, outcome, position, readMatch, type Match } from '../game/match.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { Shell, homeLink, brand, button, deviceStorage, header, tapping } from './shell.ts';
import { Table, finished, margin, verdict } from './table.ts';

const KEY = `pipped:${GAME.type}`;
const names = Object.keys(LEVELS) as Level[];

/** The game to carry on with, if there is one. */
export function unfinished(store: Keep): Match | undefined {
  const match = readMatch(store.read(`${KEY}:current`));
  return match && !outcome(position(match)) ? match : undefined;
}

/** Games against the computer with ordinary random dice, as many as you like. */
export class FreePlay extends Shell {
  #store = new Keep(deviceStorage());
  #brain: Brain;
  #base: string;

  constructor(root: HTMLElement, base: string) {
    super(root);
    this.#base = base;
    this.#brain = new Brain(base);
  }

  async start(): Promise<void> {
    this.#home();
    void engineFile(this.#base).catch(() => undefined);
  }

  get #level(): Level {
    const saved = this.#store.read(`${KEY}:level`) as Level;
    return names.includes(saved) ? saved : 'medium';
  }

  /** Games won and played at a level. */
  #tally(level: Level): [won: number, played: number] {
    const [won, played] = (this.#store.read(`${KEY}:tally:${level}`) ?? '').split('/').map(Number);
    return Number.isInteger(won) && Number.isInteger(played) ? [won!, played!] : [0, 0];
  }

  #home(): void {
    const current = unfinished(this.#store);
    const tally = h('p', { class: 'fine', 'aria-live': 'polite' });
    const choices = names.map((level) =>
      h('button', { type: 'button', onclick: () => {
        this.#store.write(`${KEY}:level`, level);
        choose();
      } }, LEVELS[level].label));
    const choose = () => {
      choices.forEach((el, i) => el.setAttribute('aria-pressed', String(names[i] === this.#level)));
      const [won, played] = this.#tally(this.#level);
      tally.textContent = played ? `You’ve won ${won} of ${played} on ${LEVELS[this.#level].label}.` : `No games finished on ${LEVELS[this.#level].label} yet.`;
    };
    choose();
    this.show(
      'start',
      draw.freeArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, GAME.name)),
        h('p', { class: 'lead' }, 'A game against the computer, whenever you like.'),
        current && button(`Carry on with your ${LEVELS[current.level].label} game`, () => void this.#play(current)),
        h('div', { class: 'levels' }, h('div', { class: 'tabs', role: 'group', 'aria-label': 'How well the computer plays' }, ...choices), tally),
        h('div', { class: 'actions' },
          button(current ? 'Start again' : 'Play', () => void this.#play(begin(this.#level, localDay())), current ? 'second' : 'main'),
          button('How it works', () => this.#help(), 'quiet'))),
    );
  }

  #help(): void {
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'You play White, moving from the 24 point down to 1 and then off the board. The first to bear off all 15 checkers wins.'),
      tapping(),
      h('p', {}, 'Easy makes plenty of mistakes. Medium makes small ones. Hard always plays the best move it can find.'),
      h('p', {}, 'The dice come from your device’s own source of randomness, and are the same whatever the level. The computer never sees a roll before it’s made. After each game you can look back at every roll.'),
      h('p', { class: 'fine' }, 'The computer uses wildbg’s neural networks, on your device. Your game is saved after every turn.'),
      button('Back', () => this.#home()),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  async #play(match: Match): Promise<void> {
    const start = this.screen;
    this.busy = true;
    try {
      await this.#brain.ready();
      if (start !== this.screen) return;
      const save = () => {
        this.#store.write(`${KEY}:current`, JSON.stringify(match));
        const end = match.ends.length === match.rolls.length && outcome(position(match));
        if (!end) return;
        const [won, played] = this.#tally(match.level);
        this.#store.write(`${KEY}:tally:${match.level}`, `${won + (end.winner === 1 ? 1 : 0)}/${played + 1}`);
      };
      const { label } = LEVELS[match.level];
      const table = new Table(match, randomRolls, this.#brain, save, GAME.name, label);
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
        button('Try again', () => void this.#play(match)),
        homeLink(),
      );
    }
  }

  #result(match: Match): void {
    const end = outcome(position(match))!;
    const { board, dice } = finished(match);
    const { label } = LEVELS[match.level];
    const [won, played] = this.#tally(match.level);
    this.show(
      'review',
      h('div', { class: 'head' }, header(GAME.name, label),
        h('div', { class: 'ending' }, h('h1', {}, verdict(end)), h('p', { class: 'say' }, margin(end)))),
      board,
      h('div', { class: 'below' },
        h('p', {}, `You’ve won ${won} of ${played} on ${label}.`),
        button('Play again', () => void this.#play(begin(match.level, localDay()))),
        button('Change the level', () => this.#home(), 'second'),
        dice,
        homeLink()),
    );
  }
}
