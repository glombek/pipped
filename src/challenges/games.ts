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
}

export const ON_A_ROLL = { type: 'on-a-roll', name: 'On a roll', schema: 1, decisions: 8, answers: 8 } as const satisfies Game;

/** One position a day, and three tries at it. */
export const BLOT = { type: 'blot', name: 'Blot', schema: 1, decisions: 1, answers: 3 } as const satisfies Game;

/** A whole game against the computer, with the same rolls for everyone that day. */
export const PRELOADED_DICE = { type: 'preloaded-dice', name: 'Preloaded dice' } as const satisfies Named;

/** A whole game against the computer, whenever you like. */
export const FREE_PLAY = { type: 'free-play', name: 'Free play' } as const satisfies Named;

/** Preloaded dice needs no files, so it isn't told its launch date by one. It shares the others'. */
export const LAUNCH = '2026-12-24';
