import { describe, expect, test } from 'vitest';
import { begin, readMatch } from '../../src/game/match.ts';
import { margin, verdict } from '../../src/ui/table.ts';

describe('two players', () => {
  const people = ['White', 'Red'] as const;

  test('results name both sides', () => {
    expect(verdict({ winner: 1, points: 1, pips: 1 }, people)).toBe('White won!');
    expect(verdict({ winner: -1, points: 2, pips: 9 }, people)).toBe('Red won a gammon!');
    expect(margin({ winner: -1, points: 2, pips: 9 }, people)).toBe('By 9 pips. White didn’t bear off a single checker, so it counts double.');
    expect(margin({ winner: 1, points: 3, pips: 90 }, people)).toBe('By 90 pips. Red still had a checker in the winner’s home or on the bar, so it counts three times.');
  });

  test('results against the computer are worded as ever', () => {
    expect(verdict({ winner: 1, points: 3, pips: 1 })).toBe('You won a backgammon!');
    expect(verdict({ winner: -1, points: 1, pips: 1 })).toBe('The computer won');
    expect(margin({ winner: 1, points: 2, pips: 1 })).toBe('By 1 pip. The computer didn’t bear off a single checker, so it counts double.');
    expect(margin({ winner: -1, points: 2, pips: 5 })).toBe('By 5 pips. You didn’t bear off a single checker, so it counts double.');
  });

  test('a saved game has no computer level', () => {
    const match = begin(undefined, '2026-12-24');
    expect('level' in match).toBe(false);
    expect(readMatch(JSON.stringify(match))).toEqual(match);
  });
});
