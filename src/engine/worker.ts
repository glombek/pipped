import type { Dice } from '../core/rules.ts';
import { decode, encode } from '../core/position.ts';
import type { Stake } from '../game/cube.ts';
import { adviseOn, type Advice } from './cube.ts';
import { Judge } from './net.ts';
import { choose, type Level } from './player.ts';
import { leading, look, type Way } from './tutor.ts';

/** The computer's move, the best ways to play a roll, how good one way is, or whether to double. Each with its answer. */
export interface Questions {
  move: [ask: { position: string; dice: Dice; level: Level; chance: number }, answer: string];
  leading: [ask: { position: string; dice: Dice }, answer: Way[]];
  look: [ask: { end: string }, answer: Way];
  cube: [ask: { position: string; stake: Stake }, answer: Advice];
}
export type Kind = keyof Questions;
export type Ask = { [K in Kind]: { id: number; kind: K } & Questions[K][0] }[Kind];
export type Answer = { id: number; answer: Questions[Kind][1] };

let judge: Judge;

/** First the networks, then one question at a time. A question holds the current roll and nothing about later ones. */
addEventListener('message', ({ data }: MessageEvent<ArrayBuffer | Ask>) => {
  if (data instanceof ArrayBuffer) {
    judge = new Judge(data);
    return;
  }
  postMessage({ id: data.id, answer: answer(data) } satisfies Answer);
});

function answer(ask: Ask): Answer['answer'] {
  if (ask.kind === 'leading') return leading(judge, ask.position, ask.dice);
  if (ask.kind === 'look') return look(judge, ask.end);
  if (ask.kind === 'cube') return adviseOn(judge, ask.position, ask.stake);
  return encode([...choose(judge, Int8Array.from(decode(ask.position)), ask.dice, ask.level, ask.chance)]);
}
