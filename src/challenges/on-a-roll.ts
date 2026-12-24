import type { Day } from '../core/dates.ts';
import { decode, flip, type Position } from '../core/position.ts';
import { findPlay, type Dice, type Step } from '../core/rules.ts';
import { markFor, pointsFor, type Mark } from '../core/scoring.ts';

export const GAME = { type: 'on-a-roll', name: 'On a roll', schema: 1, decisions: 8 } as const;

export interface Outcome {
  position: string;
  /** Thousandths. */
  equity: number;
  win: number;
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

export function parseChallenge(raw: unknown, number: number): Challenge {
  const file = raw as Record<string, any>;
  check(file && file.schema === GAME.schema, 'This challenge needs a newer version of the app');
  check(file.type === GAME.type && file.number === number && Array.isArray(file.decisions));
  check(file.decisions.length === GAME.decisions);
  const decisions = file.decisions.map((d: any): Decision => {
    check(isDice(d.dice) && Array.isArray(d.results) && d.results.length > 0);
    return {
      position: decode(d.position),
      dice: sorted(d.dice),
      outcomes: d.results.map(([position, equity, win]: [string, number, number]) => {
        check(Number.isFinite(equity) && Number.isFinite(win));
        return { position, equity, win };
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

export function grade(decision: Decision, position: string): Grade {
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

