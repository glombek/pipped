import { hittingRolls, bearResults, reasons, summary, threats } from '../challenges/bear-off.ts';
import type { Grade, Outcome } from '../challenges/challenge.ts';
import { BEAR_OFF } from '../challenges/games.ts';
import { linkedNumber } from '../challenges/share.ts';
import { isFinished, type Saved } from '../challenges/store.ts';
import { notation } from '../core/notation.ts';
import { CHECKERS, decode, off, type Position, type Side } from '../core/position.ts';
import type { Dice } from '../core/rules.ts';
import { App } from './app.ts';
import type { Board } from './board.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { Mover } from './mover.ts';
import { brand, button, header, marksKey, percent, tapping } from './shell.ts';

const checkersLeft = (position: Position, side: Side): string => {
  const left = CHECKERS - off(position, side);
  return side === 1 ? `${left} ${left === 1 ? 'checker' : 'checkers'} left` : `${left} left`;
};

/** From the spec's table, and not from any round: 6, 5 and 4 points with two checkers each, one red checker on the bar. */
const EXAMPLE = decode('A...bbb............EED....');
const EXAMPLE_DICE: Dice = [5, 4];
const SAFER = 'Aa..b.b............EED....';
const RISKIER = 'A...aab............EED....';

/** A trial, played like On a roll, but in rounds to choose from instead of one a day. */
export class BearOff extends App {
  protected override readonly noun = 'round';

  protected override get missing(): string {
    return 'This round isn’t saved on your device yet. Connect to the internet once and all of them are saved for playing offline.';
  }

  constructor(root: HTMLElement, base: string) {
    super(root, base, BEAR_OFF);
  }

  #done(number: number): boolean {
    const saved = this.store.load(number);
    return saved !== undefined && isFinished(saved, this.game);
  }

  /** The first round still to finish after this one, going back to the start if need be. */
  #next(after = 0): number | undefined {
    const { last } = this.index;
    return Array.from({ length: last }, (_, i) => ((after + i) % last) + 1).find((n) => !this.#done(n));
  }

  protected override get current(): number {
    return this.#next() ?? 1;
  }

  /** Rounds don't belong to days. */
  protected override watch(): void {}

  protected override home(number: number): void {
    if (number >= 1 && number <= this.index.last) return this.enter(number);
    this.show('message', brand(), h('h1', {}, `There’s no round ${number}`), h('p', {}, `This trial has rounds 1 to ${this.index.last}.`), button('All rounds', () => this.history()));
  }

  /** Puts the round in the address, so reloading comes back to it. */
  #choose(number: number): void {
    this.friend = undefined;
    if (linkedNumber(location.search) !== number || location.hash) history.replaceState(null, '', `${location.pathname}?c=${number}`);
    this.home(number);
  }

  protected override history(): void {
    const rows = Array.from({ length: this.index.last }, (_, i) => {
      const status = this.status(i + 1);
      return h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => this.#choose(i + 1) },
        h('strong', { class: 'when' }, `Round ${i + 1}`),
        status instanceof Node ? h('span', {}, 'Done, ', status, ' out of 100') : h('strong', {}, status ? 'Carry on' : 'Play')));
    });
    this.show('text', brand(), h('h1', {}, 'All rounds'), h('ol', { class: 'rows' }, ...rows));
  }

  protected override enter(number: number): void {
    const saved = this.store.load(number);
    const friend = this.friend?.number === number ? this.friend.result : undefined;
    if (saved && isFinished(saved, this.game)) return friend ? this.versus(saved, friend) : this.results(saved);
    this.show(
      'start',
      draw.bearArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, 'Bear off')),
        h('p', { class: 'lead' }, h('strong', {}, 'Clear your checkers. Don’t get hit.'), h('br'),
          friend
            ? `${friend.name || 'A friend'} has challenged you. Play the same five decisions, then see who did better.`
            : 'Five decisions, one best move each.'),
        h('p', { class: 'fine' }, `This is a trial of a new game. Its ${this.index.last} rounds, and your results, won’t be kept when it launches.`),
        h('div', { class: 'actions' },
          button(`${saved?.losses.length ? 'Carry on with' : 'Play'} round ${number}`, () => void this.load(number)),
          button('How it works', () => this.#about(number), 'quiet'),
          button('All rounds', () => this.history(), 'quiet'))),
    );
  }

  #about(number: number): void {
    const results = bearResults(EXAMPLE, EXAMPLE_DICE);
    const example = (title: string, key: string) => {
      const { position, off: gone, shots } = results.get(key)!;
      const on = [6, 5, 4, 3, 2, 1].filter((p) => position[p]! > 0).map((p) => `${position[p]} on ${p}`).join(', ');
      return h('figure', {}, h('figcaption', {}, h('strong', {}, title)),
        draw.homeBoard(position, `White has ${on}. Red has 1 on the bar.`),
        h('p', {}, `${gone} off, ${shots} in 36 chance of being hit`));
    };
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, `You’re White, taking your checkers off the board. A checker on its own can be hit, and then it has to go all the way round again. Here are two ways to play ${EXAMPLE_DICE.join('-')}:`),
      h('div', { class: 'compare' }, example('Safer', SAFER), example('Riskier', RISKIER)),
      h('p', {}, 'Which is right depends on the position. Red checkers marked with an exclamation mark can still hit you. You see the chances after you confirm your move.'),
      h('p', {}, 'The game then carries on from the best move, whatever you played. The dice are chosen, not random, so that every turn is a real decision and Red never hits you.'),
      button('Back', () => this.home(number)),
      tapping(),
      marksKey(this.game.scoring.lines, (loss) => `${loss / 20} ${loss === 20 ? 'point' : 'points'} of winning chance`),
      h('p', { class: 'fine' }, 'Moves are judged by the wildbg engine, which plays each position out thousands of times.'),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  protected override mover(confirmed: (position: string) => void): Mover {
    const mover = new Mover(confirmed, ['You', 'Red'], checkersLeft);
    this.dressed(mover.board);
    return mover;
  }

  protected override dressed(board: Board): Board {
    board.warn(threats);
    return board;
  }

  protected override verdict(graded: Grade, _moves: number, title: HTMLElement): HTMLElement[] {
    const { chosen, best, mark, chosenSteps, bestSteps } = graded;
    const same = chosen === best;
    const line = (label: string, o: Outcome, steps: Grade['bestSteps']) =>
      h('div', {},
        h('p', { class: 'bar-label' }, h('span', {}, `${label} `, h('strong', {}, notation(steps))), h('strong', {}, percent(o.win), h('span', { class: 'sr-only' }, ' to win'))),
        h('p', {}, summary(o, steps)));
    return [
      h('div', { class: 'verdict' }, draw.mark(mark), h('div', {}, title, h('p', {}, this.cost(graded)))),
      h('div', { class: 'bars risks' },
        !same && line('You played', chosen, chosenSteps),
        line(same ? 'You played' : 'Best was', best, bestSteps)),
      ...reasons(graded).map((reason) => h('p', { class: 'why' }, reason)),
      ...this.#rolls(graded),
    ];
  }

  /** An optional look at exactly which rolls would hit. */
  #rolls({ chosen, best }: Grade): HTMLElement[] {
    const moves: [string, Outcome][] = chosen === best ? [['Your move', best]] : [['Your move', chosen], ['Best move', best]];
    if (moves.every(([, o]) => o.risk!.shots === 0)) return [];
    const grids = h('div', { class: 'compare', hidden: true }, ...moves.map(([label, o]) => {
      const rolls = hittingRolls(decode(o.position));
      return h('figure', {}, h('figcaption', {}, h('strong', {}, label), rolls.length === 0 && ': no roll hits'), rolls.length > 0 && draw.rolls(rolls));
    }));
    const toggle = button('Show the rolls that hit', () => {
      grids.hidden = !grids.hidden;
      toggle.setAttribute('aria-expanded', String(!grids.hidden));
      toggle.textContent = grids.hidden ? 'Show the rolls that hit' : 'Hide the rolls that hit';
      if (!grids.hidden) grids.scrollIntoView({ block: 'nearest' });
    }, 'quiet');
    toggle.setAttribute('aria-expanded', 'false');
    return [toggle, grids];
  }

  protected override results(saved: Saved): void {
    const { isPerfect, totalScore } = this.game.scoring;
    const score = totalScore(saved.losses);
    const next = this.#next(saved.number);
    this.show(
      'results',
      header(this.game.name, `#${saved.number}`),
      h('div', { class: 'total' }, h('h1', { class: 'score', 'aria-label': `${score} out of 100` }, h('strong', {}, String(score)), h('span', {}, '/100')),
        isPerfect(saved.losses) && h('p', { class: 'streak' }, 'No mistakes')),
      this.rows(saved),
      h('p', { class: 'fine' }, 'Tap a decision to look at it again.'),
      next === undefined ? h('p', {}, 'That’s every round done. Thanks for trying it.') : button('Next round', () => this.#choose(next)),
      this.sharing(saved, 'Share result'),
      button('All rounds', () => this.history(), 'quiet'),
      button('What the marks mean', () => this.#about(saved.number), 'quiet'),
    );
  }
}
