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

/** One position a day, and three tries at it. */
export const BLOT = { type: 'blot', name: 'Blot', schema: 1, decisions: 1, answers: 3 } as const satisfies Game;
