import { FREE_PLAY } from '../challenges/games.ts';
import { localDay } from '../core/dates.ts';
import { LEVELS, type Level } from '../engine/player.ts';
import { begin, type Match, type Outcome } from '../game/match.ts';
import { betweenGames } from '../game/race.ts';
import { Casual, unfinished } from './casual.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { SEATS, passHelp, seating } from './pass-to-play.ts';
import { brand, button, tapping } from './shell.ts';

const LABELS = Object.fromEntries(Object.entries(LEVELS).map(([level, { label }]) => [level, label])) as Record<Level, string>;

const OPPONENTS = { computer: 'Computer', pass: 'Pass to play' };

/** Games against the computer, or someone in the same room, with ordinary random dice, as many as you like. */
export class FreePlay extends Casual {
  constructor(root: HTMLElement, base: string) {
    super(root, base, FREE_PLAY);
  }

  override async start(): Promise<void> {
    // Straight to whichever game is waiting.
    if (!unfinished(this.store, this.game, this.#people) && unfinished(this.store, this.game, !this.#people)) {
      this.store.write(`${this.key}:opponent`, this.#people ? 'computer' : 'pass');
    }
    await super.start();
  }

  /** Whether they've picked to play someone in the same room. */
  get #people(): boolean {
    return this.chosen<keyof typeof OPPONENTS>('opponent', OPPONENTS, 'computer') === 'pass';
  }

  get #seats(): keyof typeof SEATS {
    return this.chosen('seats', SEATS, 'side');
  }

  get #level(): Level {
    return this.chosen('level', LABELS, 'medium');
  }

  protected fresh = (): Match => begin(this.#people ? undefined : this.#level, localDay(), { ...this.length, ...this.tutored });
  protected detail = ({ level }: Match): string => (level ? LABELS[level] : OPPONENTS.pass);
  protected needsBrain = ({ level }: Match): boolean => level !== undefined;
  protected override opposite({ level }: Match): boolean {
    return !level && this.#seats === 'opposite';
  }

  /** Games won and played at a level. */
  #tally(level: Level): [won: number, played: number] {
    const [won, played] = (this.store.read(`${this.key}:tally:${level}`) ?? '').split('/').map(Number);
    return Number.isInteger(won) && Number.isInteger(played) ? [won!, played!] : [0, 0];
  }

  protected home(): void {
    const setup = h('div', { class: 'setup' });
    const fill = () => {
      const people = this.#people;
      const current = unfinished(this.store, this.game, people);
      const kind = current?.race ? 'match' : 'game';
      setup.replaceChildren(
        ...(current ? [button(`Carry on with your ${current.level ? `${LABELS[current.level]} ` : ''}${kind}`, () => this.carryOn(current))] : []),
        h('div', { class: 'settings' },
          people ? seating((changed) => this.choice('seats', 'How you’re sitting', SEATS, 'side', changed), () => this.#seats) : this.#levels(),
          this.lengths(),
          this.tutorChoice(people ? 'Checks both players’ moves.' : 'Checks your moves. Wins aren’t counted.')),
        h('div', { class: 'actions' },
          button(current ? 'Start again' : 'Play', () => void this.play(this.fresh()), current ? 'second' : 'main'),
          button('How it works', () => this.#help(), 'quiet')));
    };
    fill();
    this.show(
      'start',
      draw.freeArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, this.game.name)),
        h('p', { class: 'lead' }, 'Backgammon, whenever you like.'),
        this.choice('opponent', 'Who to play', OPPONENTS, 'computer', fill),
        setup),
    );
  }

  /** The computer's level, and how games on it have gone. */
  #levels(): HTMLElement {
    const tally = h('p', { class: 'fine', 'aria-live': 'polite' });
    const count = () => {
      const [won, played] = this.#tally(this.#level);
      tally.textContent = played ? `You’ve won ${won} of ${played} on ${LABELS[this.#level]}.` : `No games finished on ${LABELS[this.#level]} yet.`;
    };
    count();
    return h('div', { class: 'levels' }, this.choice('level', 'How well the computer plays', LABELS, 'medium', count), tally);
  }

  #help(): void {
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'Play White against the computer, or pass to play with someone in the same room. Each side moves from their own 24 point down to 1 and then off the board, in opposite directions. The first to bear off all 15 checkers wins.'),
      tapping(),
      this.matchHelp(),
      ...passHelp(),
      h('p', {}, h('strong', {}, 'Computer: '), 'Easy makes plenty of mistakes. Medium makes small ones. Hard always plays the best move it can find.'),
      this.tutorHelp(),
      h('p', {}, 'The dice come from your device’s own source of randomness, and are the same whatever the level. The computer never sees a roll before it’s made. After each game you can look back at every roll.'),
      h('p', { class: 'fine' }, 'The computer uses wildbg’s neural networks, on your device. Your game is saved after every turn.'),
      button('Back', () => this.home()),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  protected override ended({ level, tutor }: Match, end: Outcome): void {
    if (!level || tutor) return;
    const [won, played] = this.#tally(level);
    this.store.write(`${this.key}:tally:${level}`, `${won + (end.winner === 1 ? 1 : 0)}/${played + 1}`);
  }

  protected after(match: Match, end: Outcome): (Node | false)[] {
    const { level, race, tutor } = match;
    const over = !betweenGames(match, end);
    if (!level) return [this.again(match, end), over && button('Change how you sit', () => this.home(), 'second')];
    const [won, played] = this.#tally(level);
    return [
      h('p', {}, tutor
        ? 'You had the tutor, so this game doesn’t count towards your wins.'
        : `${race ? 'Counting every game, you’ve' : 'You’ve'} won ${won} of ${played} on ${LABELS[level]}.`),
      this.again(match, end),
      over && button('Change the level', () => this.home(), 'second'),
    ];
  }
}
