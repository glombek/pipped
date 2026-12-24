import type { Dice } from '../core/rules.ts';
import { decode, encode } from '../core/position.ts';
import { Judge } from './net.ts';
import { choose, type Level } from './player.ts';

export type Ask = { id: number; position: string; dice: Dice; level: Level; chance: number };
export type Answer = { id: number; end: string };

let judge: Judge;

/** First the networks, then one question at a time. A question holds the current roll and nothing about later ones. */
addEventListener('message', ({ data }: MessageEvent<ArrayBuffer | Ask>) => {
  if (data instanceof ArrayBuffer) {
    judge = new Judge(data);
    return;
  }
  const { id, position, dice, level, chance } = data;
  const end = choose(judge, Int8Array.from(decode(position)), dice, level, chance);
  postMessage({ id, end: encode([...end]) } satisfies Answer);
});
