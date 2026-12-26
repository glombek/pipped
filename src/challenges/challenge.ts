import type { Day } from '../core/dates.ts';
import { decode, flip, type Position } from '../core/position.ts';
import { findPlay, type Dice, type Step } from '../core/rules.ts';
import { STANDARD, type Mark } from '../core/scoring.ts';
import type { Game } from './games.ts';

export interface Risk {
  /** Checkers taken off this turn. */
  off: number;
  /** Red's rolls, out of the 36, that can hit next turn. */
  shots: number;
}

export interface Outcome {
  position: string;
  /** Thousandths. */
  equity: number;
  win: number;
  /** Only in games that have `risks`. */
  risk?: Risk;
}

export interface Decision {
  position: Position;
  dice: Dice;
  /** Best first. */
  outcomes: Outcome[];
  reply?: { dice: Dice; steps: Step[]; position: Position };
}

export interface Challenge {
  number: number;
  date: Day;
  decisions: Decision[];
}

function check(ok: unknown, message = 'This challenge file is damaged'): asserts ok {
  if (!ok) throw new Error(message);
}

/** Rolls are always said and shown higher die first. */
const sorted = ([a, b]: Dice): Dice => (a >= b ? [a, b] : [b, a]);

const isDice = (d: unknown): d is Dice =>
  Array.isArray(d) && d.length === 2 && d.every((n) => Number.isInteger(n) && n >= 1 && n <= 6);

const isCount = (n: number, most: number): boolean => Number.isInteger(n) && n >= 0 && n <= most;

export function parseChallenge(raw: unknown, number: number, game: Game): Challenge {
  const file = raw as Record<string, any>;
  check(file && file.schema === game.schema, 'This challenge needs a newer version of the app');
  check(file.type === game.type && file.number === number && Array.isArray(file.decisions));
  check(file.decisions.length === game.decisions);
  const decisions = file.decisions.map((d: any): Decision => {
    check(isDice(d.dice) && Array.isArray(d.results) && d.results.length > 0);
    return {
      position: decode(d.position),
      dice: sorted(d.dice),
      outcomes: d.results.map(([position, equity, win, off, shots]: [string, number, number, number, number]): Outcome => {
        check(Number.isFinite(equity) && Number.isFinite(win));
        if (!game.risks) return { position, equity, win };
        check(isCount(off, 4) && isCount(shots, 36));
        return { position, equity, win, risk: { off, shots } };
      }),
    };
  });
  decisions.forEach((decision: Decision, i: number) => {
    const dice = file.decisions[i].reply;
    const next = decisions[i + 1];
    check(!next === !dice);
    if (!next) return;
    check(isDice(dice));
    // The computer's steps, worked out from its own side of the board.
    const steps = findPlay(flip(decode(decision.outcomes[0]!.position)), dice, flip(next.position));
    check(steps);
    decision.reply = { dice: sorted(dice), steps, position: next.position };
  });
  return { number, date: file.date, decisions };
}

export interface Grade {
  loss: number;
  points: number;
  mark: Mark;
  /** 1 for the best. Moves worth the same share a rank. */
  rank: number;
  chosen: Outcome;
  best: Outcome;
  chosenSteps: Step[];
  bestSteps: Step[];
}

export function grade(decision: Decision, position: string, { markFor, pointsFor } = STANDARD): Grade {
  const best = decision.outcomes[0]!;
  const chosen = decision.outcomes.find((o) => o.position === position);
  check(chosen, 'That move has no score');
  const loss = best.equity - chosen.equity;
  const play = (o: Outcome) => findPlay(decision.position, decision.dice, decode(o.position)) ?? [];
  return {
    loss,
    points: pointsFor(loss),
    mark: markFor(loss),
    rank: 1 + decision.outcomes.filter((o) => o.equity > chosen.equity).length,
    chosen,
    best,
    chosenSteps: play(chosen),
    bestSteps: play(best),
  };
}

