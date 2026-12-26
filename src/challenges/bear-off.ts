import { decode, flip, off, type Position } from '../core/position.ts';
import { Turn, type Dice } from '../core/rules.ts';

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
