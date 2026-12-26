import { expect, test } from 'vitest';
import { BEAR_OFF, BLOT, ON_A_ROLL } from '../../src/challenges/games.ts';
import { Keep, Store } from '../../src/challenges/store.ts';
import { begin } from '../../src/game/match.ts';
import { matchKey } from '../../src/game/preloaded-dice.ts';
import { DAILY, allDone, compare, dayResults, decodeDay, encodeDay, gameLink, keepRival, nextGame, rivalFor, shareDay, type DayResult } from '../../src/game/today.ts';

const PAGE = 'https://pipped.joe.gl/daily';
const day: DayResult = { results: [[0, 0, 60, 0, 300, 0, 0, 0], [300, 10], [0, 0, 0, 0, 0], [1, 1, 34]], name: 'Joe' };

function storage(): globalThis.Storage {
  const held = new Map<string, string>();
  return { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => void held.set(k, v) } as unknown as globalThis.Storage;
}
const answer = (at: globalThis.Storage, game: typeof ON_A_ROLL | typeof BLOT | typeof BEAR_OFF, losses: number[]) =>
  new Store(at, game).save({ ...new Store(at, game).start(3, '2026-12-26'), choices: losses.map(() => 'x'), losses, rolls: losses.map(() => [6, 5]) });

test('the quick games come first, skipping any that are finished', () => {
  const at = storage();
  const next = (played?: string) => DAILY[nextGame(dayResults(at, 3), played)]?.type;
  expect(next()).toBe('on-a-roll');
  answer(at, BEAR_OFF, [0, 0, 0, 0, 0]);
  expect(next('bear-off')).toBe('on-a-roll');
  answer(at, ON_A_ROLL, [0, 0]); // Only begun.
  expect(next()).toBe('on-a-roll');
  answer(at, ON_A_ROLL, [0, 0, 0, 0, 0, 0, 0, 0]);
  expect(next('on-a-roll')).toBe('blot');
  answer(at, BLOT, [300, 300]);
  expect(next()).toBe('blot');
  answer(at, BLOT, [300, 300, 300]);
  expect(next('blot')).toBe('preloaded-dice');
  const game = { ...begin('medium', '2026-12-26'), rolls: [[6, 5]], ends: ['.'.repeat(24) + 'A.'] };
  new Keep(at).write(matchKey(3), JSON.stringify(game));
  expect(next('preloaded-dice')).toBeUndefined();
  const results = dayResults(at, 3);
  expect(allDone(results)).toBe(true);
  expect(results).toEqual([[0, 0, 0, 0, 0, 0, 0, 0], [300, 300, 300], [0, 0, 0, 0, 0], [1, 1, 1]]);
  expect(allDone(dayResults(at, 2))).toBe(false);
});

test('one message holds the whole day', () => {
  const words = shareDay(3, day, PAGE);
  expect(words).toMatch(/^Pipped: daily games #3\nOn a roll: \d+\/100\n[⚪⭕🔴🛑]+\nBlot: Got it in 2\n🛑⚪\nBear off: 100\/100\n⚪{5}\nPreloaded dice: Won by 34 pips\n⚪\nhttps:\/\/pipped\.joe\.gl\/daily\?c=3#\S+$/u);
  expect(decodeDay(new URL(words.split('\n').at(-1)!).hash)).toEqual(day);
});

test.each(['', 'Jo-Anne', 'a.b-c', '- 1.1.00 -', 'Zoë 🎲', '<img src=x>'])('the name %j survives the link', (name) => {
  expect(decodeDay(`#${encodeDay({ ...day, name })}`)).toEqual({ ...day, name });
});

test('damaged and unfinished days are refused', () => {
  const good = encodeDay(day);
  const parts = good.split('-');
  for (const bad of ['', '#', '%%%', parts.slice(0, 4).join('-'), [parts[1], parts[0], ...parts.slice(2)].join('-'), good.replace('-Joe', '-%E0'), `${good}${'x'.repeat(500)}`, good.slice(4)]) {
    expect(decodeDay(bad), bad).toBeUndefined();
  }
  // Blot with a try left isn't a result.
  expect(decodeDay(encodeDay({ ...day, results: day.results.map((r, i) => (i === 1 ? [300] : r)) }))).toBeUndefined();
});

test('links to one game carry the friend’s result for it', () => {
  const at = new Keep(storage());
  expect(rivalFor(at, 3)).toBeUndefined();
  keepRival(at, 3, day);
  expect(rivalFor(at, 3)).toEqual(day);
  DAILY.forEach((game, i) => {
    const link = new URL(gameLink(i, 3, 3, day), PAGE);
    expect(link.pathname + link.search).toBe(`/${game.type}?c=3`);
    expect(game.read(link.hash)).toEqual({ losses: day.results[i], name: 'Joe' });
  });
  expect(gameLink(1, 3, 3)).toBe('./blot');
  expect(gameLink(1, 2, 3)).toBe('./blot?c=2');
});

test('better results win', () => {
  const worse = [[300, 0, 300, 0, 300, 0, 0, 0], [300, 300, 300], [300, 0, 0, 0, 0], [0, 1, 5]];
  DAILY.forEach((game, i) => {
    expect(compare(game, day.results[i]!, worse[i]!)).toBe(1);
    expect(compare(game, worse[i]!, day.results[i]!)).toBe(-1);
    expect(compare(game, worse[i]!, worse[i]!)).toBe(0);
  });
});
