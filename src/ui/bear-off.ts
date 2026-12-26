import { hittingRolls, bearResults, reasons, summary, threats } from '../challenges/bear-off.ts';
import type { Grade, Outcome } from '../challenges/challenge.ts';
import { BEAR_OFF } from '../challenges/games.ts';
import type { Saved } from '../challenges/store.ts';
import { notation } from '../core/notation.ts';
import { CHECKERS, decode, off, type Position, type Side } from '../core/position.ts';
import type { Dice } from '../core/rules.ts';
import { App } from './app.ts';
import type { Board } from './board.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { Mover } from './mover.ts';
import { brand, button, marksKey, percent, tapping } from './shell.ts';

const checkersLeft = (position: Position, side: Side): string => {
  const left = CHECKERS - off(position, side);
  return side === 1 ? `${left} ${left === 1 ? 'checker' : 'checkers'} left` : `${left} left`;
};

/** From the spec's table, and not from any round: 6, 5 and 4 points with two checkers each, one red checker on the bar. */
const EXAMPLE = decode('A...bbb............EED....');
const EXAMPLE_DICE: Dice = [5, 4];
const SAFER = 'Aa..b.b............EED....';
const RISKIER = 'A...aab............EED....';

/** Played like On a roll, but showing the danger each move leaves. */
export class BearOff extends App {
  protected override readonly slogan = 'Clear your checkers. Don’t get hit.';

  constructor(root: HTMLElement, base: string) {
    super(root, base, BEAR_OFF);
  }

  protected override art(): SVGSVGElement {
    return draw.bearArt();
  }

  protected override help(number: number): void {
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

  protected override praise(saved: Saved): HTMLElement | false {
    const streak = super.praise(saved);
    return this.game.scoring.isPerfect(saved.losses) ? h('div', {}, h('p', { class: 'streak' }, 'No mistakes'), streak) : streak;
  }

  /** A perfect round has no screen of its own. */
  protected override results(saved: Saved): void {
    super.results(saved, true);
  }
}
