import { describe, expect, test } from 'vitest';
import { bearResults, hittingRolls, shots } from '../../src/challenges/bear-off.ts';
import { encode, type Position } from '../../src/core/position.ts';
import { Turn, type Dice } from '../../src/core/rules.ts';

type Points = Record<number, number>;
/** All numbered from White's side. Red's other checkers are out of the way unless told otherwise. */
function board(white: Points, red: Points): Position {
  const p = Array<number>(26).fill(0);
  for (const [at, n] of Object.entries(white)) p[Number(at)] = n;
  for (const [at, n] of Object.entries(red)) p[Number(at)] = -n;
  return p;
}
const REST = { 19: 5, 20: 5, 21: 4 };
const BAR = { 0: 1, ...REST };

/** Section 8 of the spec: start, roll, end, checkers off, rolls that hit. */
const TABLE: [string, Points, Dice, Points, number, number][] = [
  ['A safe', { 6: 3, 5: 3, 4: 2 }, [6, 1], { 6: 2, 5: 2, 4: 3 }, 1, 0],
  ['A 6/5', { 6: 3, 5: 3, 4: 2 }, [6, 1], { 6: 1, 5: 4, 4: 2 }, 1, 16],
  ['A 4/3', { 6: 3, 5: 3, 4: 2 }, [6, 1], { 6: 2, 5: 3, 4: 1, 3: 1 }, 1, 24],
  ['B bold', { 6: 2, 5: 2, 4: 2 }, [5, 4], { 6: 2, 5: 1, 4: 1 }, 2, 26],
  ['B safer', { 6: 2, 5: 2, 4: 2 }, [5, 4], { 6: 2, 4: 2, 1: 1 }, 1, 11],
  ['C bold', { 6: 2, 5: 2, 4: 2 }, [6, 5], { 6: 1, 5: 1, 4: 2 }, 2, 27],
  ['C safer', { 6: 2, 5: 2, 4: 2 }, [6, 5], { 5: 2, 4: 2, 1: 1 }, 1, 11],
  ['D', { 6: 2, 4: 2, 3: 2 }, [6, 2], { 4: 3, 3: 2 }, 1, 0],
];

describe('the spec’s table', () => {
  test.each(TABLE)('%s', (_, start, dice, end, off, hit) => {
    const found = bearResults(board(start, BAR), dice).get(encode(board(end, BAR)));
    expect(found && [found.off, found.shots]).toEqual([off, hit]);
  });
});

describe('counting shots', () => {
  const after = (white: Points, red: Points) => shots(board(white, red));
  test('two on the bar must both enter before moving on', () => {
    // One on the bar hits the 4 point with a 4, 3-1, 2-2 or 1-1: 15. With two, both dice are spent entering.
    expect(after({ 4: 1 }, BAR)).toBe(15);
    expect(after({ 4: 1 }, { 0: 2, ...REST, 21: 3 })).toBe(12); // Any 4, and 2-2, which has dice to spare. 1-1 only gets to 3
  });
  test('a blocked entry point stops the way through it', () => {
    expect(after({ 4: 1, 3: 2, 1: 2 }, BAR)).toBe(12); // Any 4, and 2-2. Not 3-1 or 1-1
  });
  test('a checker already on a home point', () => {
    // From the 2 point: 2s, 1-1. Entering behind isn't needed.
    expect(after({ 4: 1 }, { 2: 1, ...REST })).toBe(12);
    // From the bar as well, that one must come in first.
    expect(after({ 4: 1 }, { 0: 1, 2: 1, ...REST, 21: 3 })).toBe(23); // Any 4 or 2, 3-1 and 1-1
  });
  test('checkers behind Red can’t be hit', () => expect(after({ 1: 1, 2: 1 }, { 3: 1, ...REST })).toBe(0));
  test('no blots, no shots', () => expect(after({ 6: 2, 2: 3 }, BAR)).toBe(0));
  test('a closed board can’t be entered', () => {
    expect(after({ 6: 1, 5: 2, 4: 2, 3: 2, 2: 2, 1: 2 }, BAR)).toBe(11);
    expect(after({ 6: 2, 5: 2, 4: 2, 3: 2, 2: 2, 1: 2, 7: 1 }, BAR)).toBe(0);
  });
  test('a last checker that can use only one die must use the higher', () => {
    // The spec's position B, played safely. Red's 5-1 can't use both dice, so it must enter with the 5.
    // With other checkers free to use the 5, it could enter with the 1 and hit.
    const white = { 6: 2, 4: 2, 1: 1 };
    expect(after(white, BAR)).toBe(11);
    expect(after(white, { 0: 1 })).toBe(7);
  });
  test('rolls are listed both ways round', () => expect(hittingRolls(board({ 1: 1, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 }, BAR))).toHaveLength(11));
});

describe('bearing off', () => {
  test('doubles can take four off', () => {
    const results = [...bearResults(board({ 6: 4, 3: 2 }, BAR), [6, 6]).values()];
    expect(results.map((r) => [r.off, r.shots])).toEqual([[4, 0]]);
  });
  test('nothing comes off while a checker is on the bar', () => {
    const turn = new Turn(board({ 25: 1, 6: 2, 5: 2 }, REST), [6, 1]);
    expect(turn.options().every((s) => s.from === 25)).toBe(true);
    expect([...bearResults(board({ 25: 1, 6: 2, 5: 2 }, REST), [6, 1]).values()].every((r) => r.off === 0)).toBe(true);
  });
  test('being hit after a legal move', () => {
    const [bold] = [...bearResults(board({ 6: 2, 5: 2, 4: 2 }, BAR), [5, 4]).values()].filter((r) => r.off === 2);
    const theirs = bold!.position.map((_, i) => -bold!.position[25 - i]! || 0);
    const turn = new Turn(theirs, [5, 3]);
    turn.play(turn.options().find((s) => s.hit)!);
    expect(turn.position[0]).toBe(-1); // White's checker, on White's bar
  });
});
