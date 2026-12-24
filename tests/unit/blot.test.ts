import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decodeTries, headline, isOver, rating, shareTries } from '../../src/challenges/blot.ts';
import { BLOT, ON_A_ROLL } from '../../src/challenges/games.ts';
import { decodeResult, encodeResult } from '../../src/challenges/share.ts';
import { Store } from '../../src/challenges/store.ts';
import { encode } from '../../src/core/position.ts';
import { Turn } from '../../src/core/rules.ts';
import { puzzle } from '../play.ts';

const { last } = JSON.parse(readFileSync(`public/challenges/${BLOT.type}/index.json`, 'utf8'));
const link = (losses: number[], name = '') => encodeResult({ losses, name });

test('a round ends with the best move or the last try', () => {
  expect([[], [90], [90, 60], [0], [90, 0], [90, 60, 200], [90, 60, 0]].map(isOver)).toEqual([false, false, false, true, true, true, true]);
  expect([[0], [90, 0], [90, 60, 0], [90, 60, 200]].map(headline)).toEqual(['Spot on!', 'Got it in 2', 'Got it in 3', 'Blotted it!']);
  expect([[0], [90, 0], [90, 60, 0], [90, 60, 200]].map(rating)).toEqual([1, 2, 3, 4]);
});

test('shared text', () => {
  const lines = (losses: number[]) => shareTries(4, { losses, name: 'Joe' }, 'https://pipped.joe.gl/blot').split('\n');
  expect(lines([200, 90, 0])).toEqual(['Pipped: Blot #4', 'Got it in 3', '🛑🔴⚪', 'https://pipped.joe.gl/blot?c=4#1.1.5k2i00.Joe']);
  expect(lines([0]).slice(1, 3)).toEqual(['Spot on! Got it in 1', '⚪']);
  expect(lines([200, 90, 60]).slice(1, 3)).toEqual(['Blotted it!', '🛑🔴⭕']);
});

describe('links', () => {
  test.each([[[0]], [[200, 0]], [[200, 90, 60]]])('round trip %j', (losses) =>
    expect(decodeTries('#' + link(losses, 'Zoë'))).toEqual({ losses, name: 'Zoë' }));
  test.each([[[]], [[200]], [[200, 90]], [[0, 200]], [[0, 0]], [[200, 90, 60, 0]], [Array(8).fill(0)]])('refuse the impossible %j', (losses) =>
    expect(decodeTries(link(losses))).toBeUndefined());
  test('one game’s results are not another’s', () => expect(decodeResult(link([200, 90, 0]))).toBeUndefined());
});

test('results are kept apart from On a roll’s', () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), key: () => null, length: 0 };
  const store = new Store(storage, BLOT);
  store.save({ ...store.start(1, '2026-12-24'), choices: ['x'], losses: [0], rolls: [[6, 5]] });
  expect(store.load(1)?.losses).toEqual([0]);
  expect(new Store(storage, ON_A_ROLL).load(1)).toBeUndefined();
});

test('there are ten puzzles', () => expect(last).toBe(10));

test.each(Array.from({ length: last }, (_, i) => i + 1))('puzzle #%i is fair', (n) => {
  const { position, dice, outcomes } = puzzle(n);
  expect(outcomes.map((o) => o.position).sort()).toEqual([...new Turn(position, dice).results().keys()].sort());
  // One answer, clearly better than the rest, and too many moves to guess in three tries.
  expect(outcomes[0]!.equity - outcomes[1]!.equity).toBeGreaterThanOrEqual(49);
  expect(outcomes.length).toBeGreaterThanOrEqual(10);
  expect(encode(position)).toMatch(/^.[a-oA-O.]{24}.$/);
  expect(position.slice(1, 25).some((n) => Math.abs(n) === 1)).toBe(true);
});
