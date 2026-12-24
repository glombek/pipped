import type { Dice } from '../core/rules.ts';
import { results, turned } from './moves.ts';
import type { Judge, Pips } from './net.ts';

export const LEVELS = {
  /** Often plays a move that costs a little, and sometimes one that costs a lot. */
  easy: { label: 'Easy', spread: 0.11, limit: 0.4 },
  medium: { label: 'Medium', spread: 0.035, limit: 0.15 },
  /** Always the best move it can find, checked against every roll you could have next. */
  hard: { label: 'Hard', spread: 0, limit: 0 },
} as const;
export type Level = keyof typeof LEVELS;

/** How many of the most promising moves are looked at again, one roll further on. */
const DEEPER = 5;
const CLOSE = 0.16;

interface Move {
  pips: Pips;
  equity: number;
}

const best = (a: Move, b: Move): number => b.equity - a.equity;

/** Every way to play the roll, best first, judged at a glance. */
export function glance(judge: Judge, pips: Pips, [a, b]: Dice): Move[] {
  return results(pips, a, b)
    .map((end) => ({ pips: end, equity: -judge.equity(turned(end)) }))
    .sort(best);
}

/** What a position is worth after moving there, averaged over the other player's best answer to each roll. */
export function lookAhead(judge: Judge, moved: Pips): number {
  const theirs = turned(moved);
  if (!moved.some((n) => n > 0)) return -judge.equity(theirs);
  let total = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = a; b <= 6; b++) {
      let worst = Infinity;
      for (const end of results(theirs, a, b)) worst = Math.min(worst, judge.equity(turned(end)));
      total += worst * (a === b ? 1 : 2);
    }
  }
  return total / 36;
}

/**
 * The computer's move. It sees the position and its own roll, never the rolls to come.
 * `chance`, from 0 to 1, settles which of the reasonable moves an easier level plays.
 */
export function choose(judge: Judge, pips: Pips, dice: Dice, level: Level, chance: number): Pips {
  const moves = glance(judge, pips, dice);
  const top = moves[0]!;
  const { spread, limit } = LEVELS[level];
  if (spread === 0) {
    const close = moves.slice(0, DEEPER).filter((m) => top.equity - m.equity <= CLOSE);
    if (close.length < 2) return top.pips;
    return close.map(({ pips: end }) => ({ pips: end, equity: lookAhead(judge, end) })).sort(best)[0]!.pips;
  }
  // A winning move is never missed.
  if (!top.pips.some((n) => n > 0)) return top.pips;
  const fair = moves.filter((m) => top.equity - m.equity <= limit);
  const weights = fair.map((m) => Math.exp((m.equity - top.equity) / spread));
  let left = chance * weights.reduce((a, b) => a + b);
  return fair[weights.findIndex((w) => (left -= w) < 0)]?.pips ?? top.pips;
}
