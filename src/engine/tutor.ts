import { decode, encode } from '../core/position.ts';
import type { Dice } from '../core/rules.ts';
import type { Judge, Odds, Pips } from './net.ts';
import { glance, oddsAhead, promising } from './player.ts';

/** Everything here is from the side of the player who moves: where they start, where they end up, and the odds. */

/** One way to play a roll. The odds are always from looking a roll ahead, so any two can be compared. */
export interface Way extends Odds {
  end: string;
}

const pips = (position: string): Pips => Int8Array.from(decode(position));

export const look = (judge: Judge, end: string): Way => ({ end, ...oddsAhead(judge, pips(end)) });

/** The best ways to play a roll, best first. The first is what the computer would play on Hard. */
export const leading = (judge: Judge, position: string, dice: Dice): Way[] =>
  promising(glance(judge, pips(position), dice)).map((m) => look(judge, encode([...m.pips]))).sort((a, b) => b.equity - a.equity);

export interface Verdict {
  best: Way;
  chosen: Way;
  /** What the choice costs, in thousandths of a point, as in `SCORING`. */
  loss: number;
}

/** A choice that looks better than all the leading ones is the best. */
export function weigh([top]: readonly Way[], chosen: Way): Verdict {
  const best = top && top.equity > chosen.equity ? top : chosen;
  return { best, chosen, loss: Math.round((best.equity - chosen.equity) * 1000) };
}

/** What a mistake gives away, in words. A point of win chance is worth two hundredths of a point, and gammons make up the rest. */
export function cost({ best, chosen, loss }: Verdict): string {
  const drop = Math.round((best.win - chosen.win) * 1000);
  if (drop <= -5) return 'Wins more often, but gammons make it worse overall';
  if (drop < 5) return 'Wins about as often, but gammons make it worse';
  return `Win chance drops ${(drop / 10).toFixed(1)} points${loss - 2 * drop > loss / 2 ? ', and gammons cost even more' : ''}`;
}
