import type { Dice } from '../core/rules.ts';

/** 32 random bits at a time, the same every time for the same words. */
function stream(words: string): () => number {
  let a = 0x9e3779b9;
  for (const c of words) a = Math.imul(a ^ c.codePointAt(0)!, 0x01000193);
  // Mulberry32, by Tommy Ettinger, in the public domain.
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

const LIMIT = Math.floor(2 ** 32 / 6) * 6;

/** One fair die. Numbers past the last whole six are thrown away, because they'd favour the low faces. */
export function die(bits: () => number): number {
  for (;;) {
    const x = bits();
    if (x < LIMIT) return 1 + (x % 6);
  }
}

/** One die each until they differ. The higher one starts, and plays both. */
export function opening(bits: () => number): Dice {
  for (;;) {
    const dice: Dice = [die(bits), die(bits)];
    if (dice[0] !== dice[1]) return dice;
  }
}

/** Where a game's rolls come from. Turns count from 0, whoever is playing. */
export interface Rolls {
  /** At turn 0, White's die and then Red's. */
  at(turn: number): Dice;
  /** From 0 to 1, for the computer's choice between reasonable moves. Unrelated to the dice. */
  chance(turn: number): number;
}

/** The same rolls every time for the same words. Each turn stands alone, so a game can be picked up anywhere. */
export const rolls = (words: string): Rolls => ({
  at: (turn) => {
    const bits = stream(`${words} roll ${turn}`);
    return turn === 0 ? opening(bits) : [die(bits), die(bits)];
  },
  chance: (turn) => stream(`${words} choice ${turn}`)() / 2 ** 32,
});

const secure = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

/** Different every time, from the device's own source of randomness. */
export const randomRolls: Rolls = {
  at: (turn) => (turn === 0 ? opening(secure) : [die(secure), die(secure)]),
  chance: () => secure() / 2 ** 32,
};
