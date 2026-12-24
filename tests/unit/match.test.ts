import { describe, expect, test } from 'vitest';
import { FREE_PLAY } from '../../src/challenges/games.ts';
import { Keep } from '../../src/challenges/store.ts';
import { START, begin, readMatch, type Match, type Outcome } from '../../src/game/match.ts';
import { betweenGames, champion, following, scoreAfter, type Race } from '../../src/game/race.ts';
import { unfinished } from '../../src/ui/casual.ts';
import { margin, verdict } from '../../src/ui/table.ts';

const won = (winner: 1 | -1, points: 1 | 2 | 3 = 1): Outcome => ({ winner, points, pips: 9 });
const race = (to: number, white: number, red: number): Race => ({ to, before: [white, red] });

describe('matches', () => {
  test('a win counts 1, a gammon 2 and a backgammon 3, for the winner alone', () => {
    expect(scoreAfter(race(5, 1, 2), won(1))).toEqual([2, 2]);
    expect(scoreAfter(race(5, 1, 2), won(-1, 2))).toEqual([1, 4]);
    expect(scoreAfter(race(5, 1, 0), won(1, 3))).toEqual([4, 0]);
  });

  test('reaching or passing the target wins', () => {
    expect(champion(race(5, 3, 4), won(1))).toBeUndefined();
    expect(champion(race(5, 3, 4), won(1, 2))).toBe(1);
    expect(champion(race(5, 3, 4), won(-1))).toBe(-1);
    expect(champion(race(3, 2, 2), won(-1, 3))).toBe(-1);
    expect(scoreAfter(race(3, 2, 2), won(-1, 3))).toEqual([2, 5]);
  });

  test('the next game keeps the score, level and tutor, and a new match starts from nothing', () => {
    const match = begin('hard', '2026-12-24', { tutor: true, race: race(3, 1, 0) });
    expect(following(match, won(-1), '2026-12-25')).toEqual({ ...match, startedOn: '2026-12-25', race: race(3, 1, 1) });
    expect(following(match, won(1, 2), '2026-12-25').race).toEqual(race(3, 0, 0));
    expect(match.race).toEqual(race(3, 1, 0));
    const single = begin('easy', '2026-12-24');
    expect(betweenGames(single, won(1))).toBe(false);
    expect(following(single, won(1), '2026-12-24')).toEqual(single);
    expect(following(begin(undefined, '2026-12-24'), won(1), '2026-12-24')).not.toHaveProperty('level');
  });

  test('damaged scores are thrown away', () => {
    const read = (value: unknown) => readMatch(JSON.stringify({ ...begin('easy', '2026-12-24'), race: value }));
    expect(read(race(3, 2, 0))).toBeDefined();
    for (const bad of [null, 5, {}, { to: 3 }, race(0, 0, 0), race(3, 3, 0), race(3, 0, -1), race(3, .5, 0), { to: '3', before: [0, 0] }, { to: 3, before: [0] }, { to: 3, before: 'ab' }]) {
      expect(read(bad)).toBeUndefined();
    }
  });

  test('a match can be carried on between games, but not once it’s over', () => {
    const kept = (end: string | undefined, score?: Race) => {
      const match: Match = { ...begin('easy', '2026-12-24', score && { race: score }), rolls: end ? [[6, 1]] : [], ends: end ? [end] : [] };
      const keep = new Keep(undefined);
      keep.write(`pipped:${FREE_PLAY.type}:current`, JSON.stringify(match));
      return unfinished(keep, FREE_PLAY);
    };
    const gammon = '.....................O....';
    expect(kept(gammon)).toBeUndefined();
    expect(kept(START)).toBeDefined();
    expect(kept(gammon, race(3, 0, 2))).toBeDefined();
    expect(kept(gammon, race(3, 1, 2))).toBeUndefined();
    expect(kept(undefined, race(3, 1, 2))).toBeDefined();
  });

  test('the words work for anyone', () => {
    expect([verdict(won(1, 2)), verdict(won(-1)), verdict(won(1), undefined, 'match')]).toEqual(['You won a gammon!', 'The computer won', 'You won the match!']);
    expect(verdict(won(-1), ['White', 'Red'], 'match')).toBe('Red won the match!');
    expect(margin(won(-1, 2), ['White', 'Red'])).toMatch(/^By 9 pips\. White didn’t/);
    expect(margin(won(1, 2))).toMatch(/^By 9 pips\. The computer didn’t/);
  });
});
