import type { Side } from '../core/position.ts';
import { sideAt, type Match } from './match.ts';

/** The highest number on a real cube. */
export const TOP = 64;

/** What the game is worth, and who may double next. Either side may while nobody owns it. */
export interface Cube {
  value: number;
  owner?: Side;
}

/** Works out the cube from every double so far. One not yet answered doesn't count. */
export function cubeOf(match: Match): Cube {
  const taken = match.cube?.doubles.filter((d) => d.taken) ?? [];
  const last = taken.at(-1);
  return { value: 2 ** taken.length, ...(last && { owner: -sideAt(match, last.turn) as Side }) };
}

/** A double waiting for an answer. */
export const offered = (match: Match) => match.cube?.doubles.find((d) => d.taken === undefined);

/** The double just accepted, if the player who made it hasn't rolled since. */
export const justTaken = (match: Match): boolean => {
  const last = match.cube?.doubles.at(-1);
  return last?.taken === true && last.turn === match.rolls.length;
};

/** Points still needed by a side, or undefined outside a match. */
const needs = ({ race }: Match, side: Side): number | undefined => race && race.to - race.before[side === 1 ? 0 : 1];

/** The game after someone first gets within a point of winning the match has no doubling, by the Crawford rule. */
export const crawford = (match: Match): boolean => match.cube?.crawford === true;

/** Whether whoever is about to roll may double first. Never before the opening roll, or when it couldn't win them any more. */
export function mayDouble(match: Match): boolean {
  const turn = match.ends.length;
  if (!match.cube || crawford(match) || turn === 0 || match.rolls.length !== turn || offered(match)) return false;
  const side = sideAt(match, turn);
  const { value, owner } = cubeOf(match);
  return value < TOP && (owner ?? side) === side && value < (needs(match, side) ?? Infinity);
}

/** For the computer and the tutor, from the side of whoever doubles. */
export interface Stake {
  value: number;
  /** The doubler already owns the cube, rather than nobody. */
  owned: boolean;
  /** Points each still needs to win the match, the doubler's first. */
  needs?: [number, number];
}

export function stakeOf(match: Match): Stake {
  const side = sideAt(match, match.ends.length);
  const { value, owner } = cubeOf(match);
  const mine = needs(match, side);
  return { value, owned: owner === side, ...(mine !== undefined && { needs: [mine, needs(match, -side as Side)!] }) };
}
