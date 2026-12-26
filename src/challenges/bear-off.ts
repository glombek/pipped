import { decode, flip, off, type Position } from '../core/position.ts';
import { Turn, type Dice, type Step } from '../core/rules.ts';
import type { Grade } from './challenge.ts';

const DICE = [1, 2, 3, 4, 5, 6];

/** Red's rolls, out of the 36, that can hit a White checker next turn. Both orders of a roll are listed. */
export function hittingRolls(afterWhiteMoved: Position): Dice[] {
  const theirs = flip(afterWhiteMoved);
  const hits = (dice: Dice) => [...new Turn(theirs, dice).results().values()].some((steps) => steps.some((s) => s.hit));
  return DICE.flatMap((a) => DICE.map((b): Dice => [a, b])).filter(hits);
}

export const shots = (afterWhiteMoved: Position): number => hittingRolls(afterWhiteMoved).length;

/** Checkers White took off in a turn. */
export const takenOff = (before: Position, after: Position): number => off(after, 1) - off(before, 1);

export interface BearResult {
  position: Position;
  off: number;
  shots: number;
}

/** Every legal result of a roll, worked out afresh, by its encoded position. */
export function bearResults(before: Position, dice: Dice): Map<string, BearResult> {
  const keys = [...new Turn(before, dice).results().keys()];
  return new Map(
    keys.map((key) => {
      const position = decode(key);
      return [key, { position, off: takenOff(before, position), shots: shots(position) }];
    }),
  );
}

/**
 * White's own next rolls, out of the 36, after which something can be hit whatever White does, if Red
 * stays where it is. It explains most answers that the shots alone don't.
 */
export function awkwardRolls(afterWhiteMoved: Position): number {
  const awkward = (dice: Dice) => [...new Turn(afterWhiteMoved, dice).results().keys()].every((key) => shots(decode(key)) > 0);
  return DICE.flatMap((a) => DICE.map((b): Dice => [a, b])).filter(awkward).length;
}

/** Where Red still has a checker behind one of White's, so contact isn't over. Says nothing about how likely a hit is. */
export function threats(position: Position): number[] {
  const furthest = position.findLastIndex((n) => n > 0);
  return position.flatMap((n, at) => (n < 0 && at < furthest ? [at] : []));
}

export const hits = (steps: readonly Step[]): number => steps.filter((s) => s.hit).length;

/** What a move did, and the danger it left. Not for showing before the move is confirmed. */
export function summary({ risk }: Grade['chosen'], steps: readonly Step[]): string {
  return `${risk!.off} off, ${hits(steps) ? 'hits Red, ' : ''}${risk!.shots} in 36 chance of being hit`;
}

/** Fewer rolls than this apart isn't much of a reason. */
const WORTH_SAYING = 4;

/** Why the best move beats the one played, where the checkers off and the shots don't already show it. */
export function reasons({ chosen, best, mark, chosenSteps, bestSteps }: Grade): string[] {
  if (mark === 'best') return [];
  const found: string[] = [];
  const more = hits(bestSteps) - hits(chosenSteps);
  if (more > 0) found.push(`The best move hits ${hits(bestSteps) > 1 ? 'more than one red checker, and they have' : 'a red checker, which has'} to start again from the bar.`);
  const safer = chosen.risk!.shots - best.risk!.shots;
  const extraOff = best.risk!.off - chosen.risk!.off;
  // A roll or two fewer doesn't explain giving up a checker.
  const obvious = extraOff > 0 || safer > 2 || (safer > 0 && extraOff === 0);
  if (obvious) return found;
  const [yours, theirs] = [chosen, best].map((o) => awkwardRolls(decode(o.position))) as [number, number];
  if (yours - theirs >= WORTH_SAYING) {
    found.push(`If Red stays put, ${yours} of your next 36 rolls will force you to leave a checker open. After the best move, ${theirs === 0 ? 'none' : `only ${theirs}`} will.`);
  }
  return found;
}
