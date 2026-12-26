import { PRELOADED_DICE } from '../challenges/games.ts';
import { readResult, resultLink, type SharedResult } from '../challenges/share.ts';
import type { Level } from '../engine/player.ts';
import { rolls, type Rolls } from './dice.ts';
import type { Outcome } from './match.ts';

/**
 * How well the computer plays that day: mostly medium, sometimes easy, now and then hard.
 *
 * Changing this or the rolls changes every past game, so give the game a new `type` instead.
 */
export function levelFor(number: number): Level {
  // These words also keep the first games, played before levels varied, at medium.
  const chance = rolls(`preloaded-dice how good ${number}`).chance(0);
  return chance < 0.65 ? 'medium' : chance < 0.9 ? 'easy' : 'hard';
}
/** Where a game is saved. */
export const matchKey = (number: number): string => `pipped:${PRELOADED_DICE.type}:${number}`;

export const rollsFor = (number: number): Rolls => rolls(`preloaded-dice ${number}`);

/** "Won by 34 pips", with the pips the loser still had to go. */
export function headline({ winner, points, pips }: Outcome): string {
  const kind = points === 1 ? '' : points === 2 ? ' a gammon' : ' a backgammon';
  return `${winner === 1 ? 'Won' : 'Lost'}${kind} by ${pips} ${pips === 1 ? 'pip' : 'pips'}`;
}

/** Points decide it, then pips. Higher is better. */
export const rating = ({ winner, points, pips }: Outcome): number => winner * (points * 1000 + pips);

/** Uses the same link format as the other games, holding three numbers: won or lost, points, and pips. */
export const pack = ({ winner, points, pips }: Outcome, name: string): SharedResult => ({
  losses: [winner === 1 ? 1 : 0, points, pips],
  name,
});

export function unpack({ losses }: SharedResult): Outcome | undefined {
  const [won, points, pips] = losses as [number, number, number];
  const ok = losses.length === 3 && won <= 1 && points >= 1 && points <= 3 && pips >= 1 && pips <= 375 && (points === 1 || pips >= 15);
  return ok ? { winner: won ? 1 : -1, points: points as Outcome['points'], pips } : undefined;
}

export function decodeGame(fragment: string): SharedResult | undefined {
  const result = readResult(fragment);
  return result && unpack(result) ? result : undefined;
}

export const gameLines = (outcome: Outcome): string[] => [headline(outcome), (outcome.winner === 1 ? '⚪' : '🔴').repeat(outcome.points)];

export const shareGame = (number: number, outcome: Outcome, name: string, page: string): string =>
  [
    `Pipped: ${PRELOADED_DICE.name} #${number}`,
    ...gameLines(outcome),
    resultLink(page, number, pack(outcome, name)),
  ].join('\n');
