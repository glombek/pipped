export interface Game {
  /** Names the game's files, saved results and links. Never changes once published. */
  readonly type: string;
  readonly name: string;
  readonly schema: 1;
  /** Decisions in each challenge file. */
  readonly decisions: number;
  /** The most answers a player can give in one round. */
  readonly answers: number;
}

export const ON_A_ROLL = { type: 'on-a-roll', name: 'On a roll', schema: 1, decisions: 8, answers: 8 } as const satisfies Game;

/**
 * Ten puzzles to try out, all open at once. The daily version should use the type `blot`,
 * so its numbering, results and links start afresh.
 */
export const BLOT = { type: 'blot-trial', name: 'Blot', schema: 1, decisions: 1, answers: 3 } as const satisfies Game;
