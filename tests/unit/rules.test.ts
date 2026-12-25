import { describe, expect, test } from 'vitest';
import { notation } from '../../src/core/notation.ts';
import { decode, encode, flip, off, pipCount, type Position } from '../../src/core/position.ts';
import { Turn, findPlay, type Dice } from '../../src/core/rules.ts';

/** White and Red by point, all numbered from White's side. 25 is White's bar, 0 is Red's. */
function board(white: Record<number, number>, red: Record<number, number> = {}): Position {
  const position = Array<number>(26).fill(0);
  for (const [at, n] of Object.entries(white)) position[Number(at)]! += n;
  for (const [at, n] of Object.entries(red)) position[Number(at)]! -= n;
  return position;
}
const ends = (p: Position, dice: Dice) => [...new Turn(p, dice).results().keys()].sort();
const only = (...positions: Position[]) => positions.map(encode).sort();
const START = board({ 24: 2, 13: 5, 8: 3, 6: 5 }, { 1: 2, 12: 5, 17: 3, 19: 5 });

describe('positions', () => {
  test('round trip and pip counts', () => {
    expect(encode(START)).toBe('.B....e.c...Ee...C.E....b.');
    expect(decode(encode(START))).toEqual(START);
    expect(pipCount(START, 1)).toBe(167);
    expect(pipCount(START, -1)).toBe(167);
    expect(flip(flip(START))).toEqual(START);
    expect(off(board({ 1: 2 }), 1)).toBe(13);
  });
  test.each(['', 'x'.repeat(26), 'oo' + '.'.repeat(24), '<b>'])('rejects %j', (text) => expect(() => decode(text)).toThrow());
});

describe('moving', () => {
  test('a checker on the bar must enter first', () => {
    const turn = new Turn(board({ 25: 1, 6: 3 }, { 22: 2 }), [4, 3]);
    expect(turn.options()).toEqual([{ from: 25, to: 21, die: 4, hit: false }]);
  });
  test('no move when the bar is blocked', () => {
    const p = board({ 25: 1, 6: 3 }, { 22: 2, 21: 2 });
    const turn = new Turn(p, [4, 3]);
    expect(turn.complete).toBe(true);
    expect(ends(p, [4, 3])).toEqual(only(p));
  });
  test('two on the bar and one way in uses one die', () => {
    expect(ends(board({ 25: 2, 6: 3 }, { 22: 2 }), [4, 3])).toEqual(only(board({ 25: 1, 21: 1, 6: 3 }, { 22: 2 })));
  });
  test('doubles stop when blocked', () => {
    expect(ends(board({ 13: 1 }, { 4: 2 }), [3, 3])).toEqual(only(board({ 7: 1 }, { 4: 2 })));
  });
  test('the higher die when either fits but not both', () => {
    expect(ends(board({ 13: 1 }, { 4: 2 }), [6, 3])).toEqual(only(board({ 7: 1 }, { 4: 2 })));
  });
  test('the lower die when only it fits', () => {
    expect(ends(board({ 13: 1 }, { 4: 2, 7: 2 }), [6, 3])).toEqual(only(board({ 10: 1 }, { 4: 2, 7: 2 })));
  });
  test('a step that would waste the other die is not offered', () => {
    // The 6 could be played 8/2, but then the 3 has nowhere to go. 11/5 leaves 8/5.
    const p = board({ 11: 1, 8: 1 }, { 1: 2, 24: 2 });
    const turn = new Turn(p, [6, 3]);
    for (const step of turn.options()) {
      turn.play(step);
      expect(turn.complete).toBe(false);
      turn.undo();
    }
    // Only 7/1 then 4/1 uses both; 7/4 first would leave no 6.
    const forced = new Turn(board({ 7: 1, 4: 1 }), [6, 3]);
    expect(forced.options().some((s) => s.from === 7 && s.die === 3)).toBe(true); // 7/4, then 4/off with the 6
    const tight = new Turn(board({ 13: 1, 9: 1 }, { 10: 2, 4: 2, 7: 0, 1: 2, 3: 2 }), [6, 3]);
    expect(tight.options()).toEqual([
      { from: 13, to: 7, die: 6, hit: false },
      { from: 9, to: 6, die: 3, hit: false },
    ]);
  });
  test('hitting sends a blot to the bar', () => {
    const turn = new Turn(board({ 8: 2 }, { 5: 1, 3: 2 }), [3, 1]);
    turn.play(turn.options().find((s) => s.die === 3)!);
    expect(turn.position[5]).toBe(1);
    expect(turn.position[0]).toBe(-1);
  });
  test('undo restores everything', () => {
    const turn = new Turn(START, [6, 5]);
    turn.play(turn.options()[0]!);
    expect(turn.undo()).toBe(true);
    expect(turn.position).toEqual(START);
    expect(turn.remaining).toEqual([6, 5]);
    expect(turn.undo()).toBe(false);
  });
  test('refuses an illegal step', () => {
    expect(() => new Turn(START, [6, 5]).play({ from: 24, to: 19, die: 5, hit: false })).toThrow();
  });
});

describe('bearing off', () => {
  test('a larger roll takes the furthest checker', () => {
    expect(ends(board({ 4: 1, 2: 1 }), [6, 5])).toEqual(only(board({})));
  });
  test('not over a checker further back', () => {
    expect(new Turn(board({ 6: 1, 3: 1 }), [4, 4]).options().map((s) => s.from)).toEqual([6]);
  });
  test('not while a checker is outside', () => {
    expect(new Turn(board({ 7: 1, 1: 1 }), [2, 1]).options().every((s) => s.to !== 0)).toBe(true);
  });
});

describe('tapping a destination', () => {
  test('offers both dice with one checker', () => {
    expect([...new Turn(START, [6, 5]).destinations(24).keys()].sort()).toEqual([13, 18]);
  });
  test('takes the route that hits, whichever die that needs first', () => {
    for (const blot of [8, 9]) {
      const found = new Turn(board({ 10: 1, 6: 2 }, { [blot]: 1 }), [2, 1]).destinations(10);
      expect([...found.keys()].sort()).toEqual([7, 8, 9]);
      expect(found.get(7)!.map((s) => s.to)).toEqual([blot, 7]);
    }
  });
});

describe('notation', () => {
  const played = (p: Position, dice: Dice, end: Position) => notation(findPlay(p, dice, end)!);
  test('joins, counts and marks hits', () => {
    expect(played(START, [3, 1], board({ 24: 2, 13: 5, 8: 2, 6: 4, 5: 2 }, { 1: 2, 12: 5, 17: 3, 19: 5 }))).toBe('8/5, 6/5');
    expect(played(START, [6, 5], board({ 24: 1, 13: 6, 8: 3, 6: 5 }, { 1: 2, 12: 5, 17: 3, 19: 5 }))).toBe('24/13');
    expect(played(START, [3, 3], board({ 24: 2, 13: 5, 8: 1, 6: 3, 5: 2, 3: 2 }, { 1: 2, 12: 5, 17: 3, 19: 5 }))).toBe('8/5(2), 6/3(2)');
    expect(played(board({ 25: 1, 6: 2 }, { 22: 1 }), [3, 1], board({ 22: 1, 6: 1, 5: 1 }, { 0: 1 }))).toBe('bar/22*, 6/5');
    expect(played(board({ 4: 1, 2: 1 }), [6, 5], board({}))).toBe('4/off, 2/off');
    expect(notation([])).toBe('no move');
  });
});
