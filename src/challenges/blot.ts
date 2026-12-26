import { SCORING, markFor } from '../core/scoring.ts';
import type { Outcome } from './challenge.ts';
import { BLOT } from './games.ts';
import { readResult, resultLink, type SharedResult } from './share.ts';

/** A round is the loss of each try so far. It ends with the best move, or when the tries run out. */
export const isSolved = (losses: readonly number[]): boolean => losses.some((l) => markFor(l) === 'best');
export const isOver = (losses: readonly number[]): boolean => isSolved(losses) || losses.length >= BLOT.answers;

export function headline(losses: readonly number[]): string {
  if (!isSolved(losses)) return 'Blotted it!';
  return losses.length === 1 ? 'Spot on!' : `Got it in ${losses.length}`;
}

/** Tries needed, counting a miss as one more than there were. Lower is better. */
export const rating = (losses: readonly number[]): number => (isSolved(losses) ? losses.length : BLOT.answers + 1);

/** Says so when at least half of what a try cost is gammons, because its winning chance won't show it. */
export function gammonNote(best: Outcome, chosen: Outcome): string | undefined {
  const loss = best.equity - chosen.equity;
  const fewerWins = best.win - chosen.win;
  // Each extra win is worth two points: one won, and one not lost. The rest of the loss is gammons.
  if (markFor(loss) === 'best' || loss - 2 * fewerWins < loss / 2) return undefined;
  if (fewerWins <= 0) return 'Wins as often, but does worse on gammons.';
  return fewerWins < 40 ? 'Wins almost as often, but does worse on gammons.' : 'Wins less often, and does worse on gammons.';
}

export function decodeTries(fragment: string): SharedResult | undefined {
  const result = readResult(fragment);
  // Exactly one finished round: nothing after the best move, and no stopping early.
  const { losses } = result ?? { losses: [] };
  const ok = losses.length <= BLOT.answers && isOver(losses) && !isSolved(losses.slice(0, -1));
  return ok ? result : undefined;
}

export const triesLines = (losses: readonly number[]): string[] => [
  losses.length === 1 ? 'Spot on! Got it in 1' : headline(losses),
  losses.map((l) => SCORING.marks[markFor(l)].emoji).join(''),
];

export function shareTries(number: number, result: SharedResult, page: string): string {
  return [
    `Pipped: ${BLOT.name} #${number}`,
    ...triesLines(result.losses),
    resultLink(page, number, result),
  ].join('\n');
}
