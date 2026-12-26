import { BEAR_OFF_LINES, STANDARD, scoringWith, type Scoring } from '../core/scoring.ts';

export interface Named {
  /** Names the game's address, files, saved results and links. Never changes once published. */
  readonly type: string;
  readonly name: string;
}

/** A game whose rounds come from challenge files. */
export interface Game extends Named {
  readonly schema: 1;
  /** Decisions in each challenge file. */
  readonly decisions: number;
  /** The most answers a player can give in one round. */
  readonly answers: number;
  readonly scoring: Scoring;
  /** Where its files and saved results are kept, if not under its type. */
  readonly folder?: string;
  /** Whether results also say how many checkers come off, and how many rolls could hit. */
  readonly risks?: boolean;
  /** Added to the shared score of a round without a mistake. */
  readonly cheer?: string;
}

export const ON_A_ROLL = { type: 'on-a-roll', name: 'On a roll', schema: 1, decisions: 8, answers: 8, scoring: STANDARD, cheer: 'I’m on a roll!' } as const satisfies Game;

/** One position a day, and three tries at it. */
export const BLOT = { type: 'blot', name: 'Blot', schema: 1, decisions: 1, answers: 3, scoring: STANDARD } as const satisfies Game;

/** Bearing off with a red checker still in the way. An unlisted trial for now: its rounds will be
 * replaced, so everything about them is kept where the real game will never look. */
export const BEAR_OFF = {
  type: 'bear-off', name: 'Bear off (trial)', folder: 'bear-off-trial', schema: 1, decisions: 5, answers: 5, scoring: scoringWith(BEAR_OFF_LINES), risks: true,
} as const satisfies Game;

/** A whole game against the computer, with the same rolls for everyone that day. */
export const PRELOADED_DICE = { type: 'preloaded-dice', name: 'Preloaded dice' } as const satisfies Named;

/** A whole game against the computer, whenever you like. */
export const FREE_PLAY = { type: 'free-play', name: 'Free play' } as const satisfies Named;

/** Preloaded dice needs no files, so it isn't told its launch date by one. It shares the others'. */
export const LAUNCH = '2026-12-24';
