import { FREE_PLAY } from '../challenges/games.ts';
import { localDay } from '../core/dates.ts';
import { LEVELS, type Level } from '../engine/player.ts';
import { begin, type Match, type Outcome } from '../game/match.ts';
import { Casual } from './casual.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { brand, button, tapping } from './shell.ts';

const LABELS = Object.fromEntries(Object.entries(LEVELS).map(([level, { label }]) => [level, label])) as Record<Level, string>;

/** Games against the computer with ordinary random dice, as many as you like. */
export class FreePlay extends Casual {
  constructor(root: HTMLElement, base: string) {
    super(root, base, FREE_PLAY);
  }

  get #level(): Level {
    return this.chosen('level', LABELS, 'medium');
  }

  protected fresh = (): Match => begin(this.#level, localDay(), this.tutored);
  protected detail = (match: Match): string => LABELS[match.level!];
  protected needsBrain = (): boolean => true;

  /** Games won and played at a level. */
  #tally(level: Level): [won: number, played: number] {
    const [won, played] = (this.store.read(`${this.key}:tally:${level}`) ?? '').split('/').map(Number);
    return Number.isInteger(won) && Number.isInteger(played) ? [won!, played!] : [0, 0];
  }

  protected home(): void {
    const { current } = this;
    const tally = h('p', { class: 'fine', 'aria-live': 'polite' });
    const count = () => {
      const [won, played] = this.#tally(this.#level);
      tally.textContent = played ? `You’ve won ${won} of ${played} on ${LABELS[this.#level]}.` : `No games finished on ${LABELS[this.#level]} yet.`;
    };
    count();
    this.show(
      'start',
      draw.freeArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, this.game.name)),
        h('p', { class: 'lead' }, 'A game against the computer, whenever you like.'),
        current && button(`Carry on with your ${LABELS[current.level!]} game`, () => void this.play(current)),
        h('div', { class: 'levels' }, this.choice('level', 'How well the computer plays', LABELS, 'medium', count), tally),
        this.tutorChoice('It checks your moves and gives hints. Games with the tutor don’t count above.'),
        h('div', { class: 'actions' },
          button(current ? 'Start again' : 'Play', () => void this.play(this.fresh()), current ? 'second' : 'main'),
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
      this.tutorHelp(),
      h('p', {}, 'The dice come from your device’s own source of randomness, and are the same whatever the level. The computer never sees a roll before it’s made. After each game you can look back at every roll.'),
      h('p', { class: 'fine' }, 'The computer uses wildbg’s neural networks, on your device. Your game is saved after every turn.'),
      button('Back', () => this.home()),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  protected override ended({ level, tutor }: Match, end: Outcome): void {
    if (tutor) return;
    const [won, played] = this.#tally(level!);
    this.store.write(`${this.key}:tally:${level}`, `${won + (end.winner === 1 ? 1 : 0)}/${played + 1}`);
  }

  protected after({ level, tutor }: Match): Node[] {
    const [won, played] = this.#tally(level!);
    return [
      h('p', {}, tutor ? 'You had the tutor, so this game doesn’t count towards your wins.' : `You’ve won ${won} of ${played} on ${LABELS[level!]}.`),
      button('Play again', () => void this.play(begin(level, localDay(), tutor && { tutor }))),
      button('Change the level', () => this.home(), 'second'),
    ];
  }
}
