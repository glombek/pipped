import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { Keep } from '../../src/challenges/store.ts';
import { decode, encode, flip } from '../../src/core/position.ts';
import { Turn } from '../../src/core/rules.ts';
import { results, turned } from '../../src/engine/moves.ts';
import { FILE, Judge } from '../../src/engine/net.ts';
import { choose, glance } from '../../src/engine/player.ts';
import { die, randomRolls, rolls } from '../../src/game/dice.ts';
import { decodeGame, headline, levelFor, pack, rating, rollsFor, shareGame, unpack } from '../../src/game/preloaded-dice.ts';
import { START, begin, countDice, outcome, readMatch, sideAt, type Outcome } from '../../src/game/match.ts';
import { encodeResult } from '../../src/challenges/share.ts';

const judge = new Judge(new Uint8Array(readFileSync(`public/${FILE}`)).buffer);
const pips = (text: string) => Int8Array.from(decode(text));

describe('dice', () => {
  test('the same words always give the same rolls', () => {
    // Published. If this changes, every past game changes with it.
    expect(Array.from({ length: 12 }, (_, i) => rollsFor(1).at(i).join('')).join(' ')).toMatchInlineSnapshot(`"61 42 23 66 35 43 15 51 11 13 53 23"`);
    expect(rollsFor(1).at(30)).toEqual(rollsFor(1).at(30));
    expect(Array.from({ length: 40 }, (_, i) => rollsFor(2).at(i))).not.toEqual(Array.from({ length: 40 }, (_, i) => rollsFor(1).at(i)));
  });

  test.each([['set', (game: number) => rolls(`test ${game}`)], ['random', () => randomRolls]] as const)('%s rolls are fair', (_, source) => {
    const pairs = Array<number>(36).fill(0);
    const next = Array<number>(36).fill(0);
    const n = 144_000;
    let before = 1;
    for (let game = 0; game < n / 60; game++) {
      const from = source(game);
      for (let turn = 1; turn <= 60; turn++) {
        const [a, b] = from.at(turn);
        pairs[a * 6 + b - 7]!++;
        next[before * 6 + a - 7]!++; // Does one roll hint at the following one?
        before = a;
      }
    }
    for (const counts of [pairs, next]) {
      const chi = counts.reduce((sum, c) => sum + (c - n / 36) ** 2 / (n / 36), 0);
      expect(chi).toBeLessThan(80); // 35 on average, and past 80 about once in 50,000 tries.
    }
  });

  test('numbers that would favour low faces are thrown away', () => {
    const bits = [2 ** 32 - 1, 2 ** 32 - 4, 5];
    expect(die(() => bits.shift()!)).toBe(6);
  });

  test('the daily level is mostly medium, sometimes easy, now and then hard', () => {
    const levels = Array.from({ length: 1000 }, (_, i) => levelFor(i + 1));
    // Published too. The first games were played when every one was medium.
    expect(levels.slice(0, 20).map((l) => l[0]).join('')).toBe('mmmmmemmmmmemmmmmheh');
    const share = (level: string) => levels.filter((l) => l === level).length / 1000;
    expect(share('medium')).toBeCloseTo(0.65, 1);
    expect(share('easy')).toBeCloseTo(0.25, 1);
    expect(share('hard')).toBeCloseTo(0.1, 1);
  });

  test('the opening roll is never a double', () => {
    for (let i = 0; i < 500; i++) {
      const [a, b] = rolls(`opening ${i}`).at(0);
      expect(a).not.toBe(b);
    }
  });
});

describe('the computer', () => {
  test('knows the same moves as the rules', () => {
    let position = decode(START);
    const dice = rolls('moves');
    for (let turn = 1; turn < 600; turn++) {
      const roll = dice.at(turn);
      const legal = [...new Turn(position, roll).results().keys()].sort();
      const quick = results(Int8Array.from(position), ...roll).map((p) => encode([...p])).sort();
      expect(quick).toEqual(legal);
      const next = decode(legal[Math.floor(dice.chance(turn) * legal.length)]!);
      position = outcome(next) ? decode(START) : flip(next);
    }
  });

  test('opens 3-1 the way everyone does', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      expect(encode([...choose(judge, pips(START), [3, 1], level, 0)])).toBe('.B...bd.b...Ee...C.E....b.');
    }
  });

  test('easier levels stay within their limits, and depend only on what they are told', () => {
    const moves = glance(judge, pips(START), [6, 4]);
    for (const [level, limit] of [['easy', 0.4], ['medium', 0.15]] as const) {
      const played = Array.from({ length: 50 }, (_, i) => encode([...choose(judge, pips(START), [6, 4], level, i / 50)]));
      expect(new Set(played).size).toBeGreaterThan(1);
      for (const end of played) expect(moves[0]!.equity - moves.find((m) => encode([...m.pips]) === end)!.equity).toBeLessThanOrEqual(limit);
      expect(choose(judge, pips(START), [6, 4], level, 0.7)).toEqual(choose(judge, pips(START), [6, 4], level, 0.7));
    }
  });

  test('never misses a win', () => {
    const at = pips('.aa...................AA..');
    for (let i = 0; i < 20; i++) expect(choose(judge, at, [2, 1], 'easy', i / 20).some((n) => n > 0)).toBe(false);
  });

  test('knows what finished games are worth', () => {
    const lost = (text: string) => judge.equity(pips(text));
    expect(lost('.a........................')).toBe(-1);
    expect(lost('.o........................')).toBe(-2);
    expect(lost('.n.................a......')).toBe(-3);
    expect(judge.equity(turned(pips('.n.................a......')))).toBe(3);
  });
});

describe('a match', () => {
  const at = (text: string) => outcome(decode(text));
  test('outcomes', () => {
    expect(at(START)).toBeUndefined();
    expect(at('....................AB....')).toEqual({ winner: 1, points: 1, pips: 13 });
    expect(at('...................O......')).toEqual({ winner: 1, points: 2, pips: 90 });
    expect(at('A..................N......')).toEqual({ winner: 1, points: 3, pips: 109 });
    expect(at('....A..............N......')?.points).toBe(3);
    expect(at('.o........................')).toEqual({ winner: -1, points: 2, pips: 15 });
    expect(at('.n.......................a')?.points).toBe(3);
    expect(at('.b........................')).toEqual({ winner: -1, points: 1, pips: 2 });
  });

  test('turns alternate from the higher opening die', () => {
    const match = { ...begin('hard', '2026-12-24'), rolls: [[2, 5], [3, 3], [1, 2]] as [number, number][] };
    expect([0, 1, 2].map((t) => sideAt(match, t))).toEqual([-1, 1, -1]);
    expect(countDice(match, 1)).toEqual({ rolls: 1, doubles: 1, average: 12 });
    expect(countDice(match, -1)).toEqual({ rolls: 2, doubles: 0, average: 5 });
  });

  test('damaged saves are ignored', () => {
    const match = { ...begin('easy', '2026-12-24'), rolls: [[6, 1]], ends: [] as string[] };
    const read = (change: object) => readMatch(JSON.stringify({ ...match, ...change }));
    expect(read({})).toEqual(match);
    for (const change of [{ level: 'silly' }, { rolls: [[6, 6]] }, { rolls: [[7, 1]] }, { rolls: [] , ends: [START] }, { ends: ['x'] }, { schema: 2 }]) expect(read(change)).toBeUndefined();
    expect(readMatch(null)).toBeUndefined();
    expect(readMatch('{')).toBeUndefined();
  });
});

describe('sharing Preloaded dice', () => {
  const won: Outcome = { winner: 1, points: 1, pips: 34 };
  const page = 'https://pipped.joe.gl/preloaded-dice';
  test('text', () => {
    expect(shareGame(3, won, 'Joe', page).split('\n')).toEqual(['Pipped: Preloaded dice #3', 'Won by 34 pips', '⚪', `${page}?c=3#1.1.01010y.Joe`]);
    expect(shareGame(3, { winner: -1, points: 2, pips: 101 }, '', page).split('\n').slice(1, 3)).toEqual(['Lost a gammon by 101 pips', '🔴🔴']);
    expect(headline({ winner: -1, points: 1, pips: 1 })).toBe('Lost by 1 pip');
  });
  test('links', () => {
    expect(unpack(decodeGame('#1.1.01010y.Joe')!)).toEqual(won);
    const link = (losses: number[]) => decodeGame(encodeResult({ losses, name: '' }));
    for (const losses of [[], [1, 1], [2, 1, 5], [1, 0, 5], [1, 4, 90], [1, 1, 0], [0, 2, 3], [1, 1, 376], [1, 1, 5, 5]]) expect(link(losses)).toBeUndefined();
    expect(pack(won, 'x').losses).toEqual([1, 1, 34]);
  });
  test('points beat pips', () => {
    const order: Outcome[] = [{ winner: -1, points: 2, pips: 20 }, { winner: -1, points: 1, pips: 60 }, { winner: -1, points: 1, pips: 3 }, { winner: 1, points: 1, pips: 3 }, won, { winner: 1, points: 2, pips: 16 }];
    expect([...order].reverse().sort((a, b) => rating(a) - rating(b))).toEqual(order);
  });
});

test('the name is shared between games', () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), key: () => null, length: 0 };
  new Keep(storage).name = 'Joe';
  expect(new Keep(storage).name).toBe('Joe');
});
