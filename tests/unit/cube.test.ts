import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { encode } from '../../src/core/position.ts';
import { advise, adviseOn, decide, gain, worthOf } from '../../src/engine/cube.ts';
import { FILE, Judge } from '../../src/engine/net.ts';
import { crawford, cubeOf, justTaken, mayDouble, offered, stakeOf, type Stake } from '../../src/game/cube.ts';
import { START, begin, pointsOf, readMatch, result, type Match } from '../../src/game/match.ts';
import { crawfordNext, following, scoreAfter } from '../../src/game/race.ts';
import { answeringTip, doublingTip, objection } from '../../src/ui/cube.ts';

const judge = new Judge(new Uint8Array(readFileSync(`public/${FILE}`)).buffer);
const FRESH: Stake = { value: 1, owned: false };
/** Checkers by point, each side counting from their own. */
function board(white: Record<number, number>, red: Record<number, number>): string {
  const p = Array<number>(26).fill(0);
  for (const [at, n] of Object.entries(white)) p[Number(at)] = n;
  for (const [at, n] of Object.entries(red)) p[25 - Number(at)] = -n;
  return encode(p);
}
/** A race with every checker near home, totalling some number of pips. */
function race(pips: number): Record<number, number> {
  const at = [1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 7, 7, 8];
  for (let i = 14; at.reduce((a, b) => a + b) < pips; i = i <= 3 ? 14 : i - 1) at[i] = Math.min(12, at[i]! + 1);
  return at.reduce<Record<number, number>>((all, n) => ({ ...all, [n]: (all[n] ?? 0) + 1 }), {});
}

type Doubles = NonNullable<Match['cube']>['doubles'];
/** White starts, so White is about to roll whenever the number of turns is even. */
const after = (turns: number, doubles: Doubles = [], extra: Partial<Match> = {}): Match => ({
  ...begin('hard', '2026-12-25'), rolls: Array.from({ length: turns }, () => [6, 1]), ends: Array<string>(turns).fill(START), cube: { doubles }, ...extra,
});

describe('the doubling cube', () => {
  test('starts with nobody, then belongs to whoever took it', () => {
    expect(cubeOf(after(2))).toEqual({ value: 1 });
    expect(cubeOf(after(2, [{ turn: 2, taken: true }]))).toEqual({ value: 2, owner: -1 });
    expect(cubeOf(after(5, [{ turn: 2, taken: true }, { turn: 5, taken: true }]))).toEqual({ value: 4, owner: 1 });
    expect(cubeOf(after(2, [{ turn: 2 }]))).toEqual({ value: 1 });
  });

  test('only whoever has it can double, before rolling and after the opening', () => {
    expect(mayDouble(after(0))).toBe(false);
    expect(mayDouble(after(1))).toBe(true);
    expect(mayDouble({ ...after(1), cube: undefined } as unknown as Match)).toBe(false);
    const taken: Doubles = [{ turn: 2, taken: true }];
    expect(mayDouble(after(2, taken))).toBe(false);
    expect(justTaken(after(2, taken))).toBe(true);
    expect(mayDouble(after(3, taken))).toBe(true);
    expect(justTaken(after(3, taken))).toBe(false);
    expect(mayDouble(after(4, taken))).toBe(false);
    expect(mayDouble({ ...after(3), rolls: [...after(3).rolls, [2, 1]] })).toBe(false);
    expect(mayDouble(after(2, [{ turn: 2 }]))).toBe(false);
    expect(offered(after(2, [{ turn: 2 }]))).toBeDefined();
    const top = Array.from({ length: 6 }, (_, i) => ({ turn: i + 1, taken: true }));
    expect(cubeOf(after(7, top)).value).toBe(64);
    expect(mayDouble(after(7, top))).toBe(false);
  });

  test('not when it couldn’t win any more of the match, or in the Crawford game', () => {
    expect(mayDouble(after(2, [], { race: { to: 3, before: [2, 0] } }))).toBe(false);
    expect(mayDouble(after(1, [], { race: { to: 3, before: [2, 0] } }))).toBe(true);
    const special = after(1, [], { race: { to: 3, before: [2, 0] }, cube: { doubles: [], crawford: true } });
    expect(mayDouble(special)).toBe(false);
    expect(crawford(special)).toBe(true);
    expect(stakeOf(after(3, [{ turn: 2, taken: true }], { race: { to: 5, before: [3, 1] } }))).toEqual({ value: 2, owned: true, needs: [4, 2] });
  });

  test('dropping loses what it was worth before, and gammons count on top', () => {
    const dropped = result(after(3, [{ turn: 2, taken: true }, { turn: 3, taken: false }]))!;
    expect(dropped).toMatchObject({ winner: -1, points: 1, cube: 2, dropped: true, pips: 167 });
    expect(pointsOf(dropped)).toBe(2);
    expect(result(after(3, [{ turn: 3 }]))).toBeUndefined();
    const gammon = { ...after(3, [{ turn: 1, taken: true }]) };
    gammon.ends[2] = '.....................O....';
    expect(pointsOf(result(gammon)!)).toBe(4);
    expect(scoreAfter({ to: 7, before: [1, 1] }, result(gammon)!)).toEqual([5, 1]);
  });

  test('the game after someone first needs one point has no doubling, and later ones do', () => {
    const won = (winner: 1 | -1, cube = 1) => ({ winner, points: 1, pips: 9, cube }) as const;
    let match = after(1, [], { race: { to: 5, before: [2, 2] } });
    expect(crawfordNext(match, won(1))).toBe(false);
    expect(crawfordNext(match, won(1, 2))).toBe(true);
    match = following(match, won(1, 2), '2026-12-25');
    expect(match.cube).toEqual({ doubles: [], crawford: true });
    match = following(match, won(-1), '2026-12-25');
    expect(match.race!.before).toEqual([4, 3]);
    expect(match.cube).toEqual({ doubles: [] });
    match = following(match, won(-1), '2026-12-25');
    expect(match.cube).toEqual({ doubles: [] });
    expect(following(match, won(-1), '2026-12-25')).toMatchObject({ race: { before: [0, 0] }, cube: { doubles: [] } });
    expect(following(begin('easy', '2026-12-25'), won(1), '2026-12-25')).not.toHaveProperty('cube');
  });

  test('damaged cubes are thrown away', () => {
    const read = (match: unknown) => readMatch(JSON.stringify(match));
    for (const good of [after(1), after(2, [{ turn: 2 }]), after(2, [{ turn: 2, taken: false }]), after(4, [{ turn: 1, taken: true }, { turn: 4, taken: true }])]) expect(read(good)).toEqual(good);
    const bad: unknown[] = [null, 1, {}, { doubles: 1 }, { doubles: [null] }, { doubles: [{ turn: 0, taken: true }] }, { doubles: [{ turn: 9, taken: true }] }, { doubles: [{ turn: 1 }] }, { doubles: [{ turn: 1, taken: false }] },
      { doubles: [{ turn: 1, taken: 1 }] }, { doubles: [{ turn: 1, taken: true }, { turn: 3, taken: true }] }, { doubles: [{ turn: 2, taken: true }, { turn: 1, taken: true }] }, { doubles: [{ turn: 1, taken: true }], crawford: true }, { doubles: [], crawford: 1 }];
    for (const cube of bad) expect(read({ ...after(4), cube }), JSON.stringify(cube)).toBeUndefined();
  });
});

describe('advice about the cube', () => {
  // Red bears off for certain next turn, so White's next roll decides everything.
  test.each([
    ['6 and 1, 15 rolls of 36', { 6: 1, 1: 1 }, 15, false, true],
    ['5 and 2, 19 rolls', { 5: 1, 2: 1 }, 19, true, true],
    ['4 and 2, 23 rolls', { 4: 1, 2: 1 }, 23, true, true],
    ['4 and 1, 29 rolls', { 4: 1, 1: 1 }, 29, true, false],
  ] as const)('exactly right on the last roll: %s', (_, white, rolls, double, take) => {
    const advice = adviseOn(judge, board(white, { 1: 1 }), FRESH);
    expect(advice.win).toBeCloseTo(rolls / 36, 2);
    expect(advice.roll).toBeCloseTo((2 * rolls) / 36 - 1, 2);
    expect(advice.take).toBeCloseTo(2 * ((2 * rolls) / 36 - 1), 2);
    expect(gain(advice, 'double') > 0).toBe(double);
    expect(gain(advice, 'take') > 0).toBe(take);
    expect(1 - advice.win > advice.needed).toBe(take);
  });

  // The usual rule for a race of about 100 pips: double from 8% ahead, redouble from 9%, and take until 12% behind.
  test('doubles races about when people do', { timeout: 60_000 }, () => {
    const at = (theirs: number, stake = FRESH) => adviseOn(judge, board(race(100), race(theirs)), stake);
    expect(gain(at(101), 'double')).toBeLessThan(0);
    expect(gain(at(109), 'double')).toBeGreaterThan(0);
    expect(gain(at(103, { value: 2, owned: true }), 'double')).toBeLessThan(0);
    expect(gain(at(110, { value: 2, owned: true }), 'double')).toBeGreaterThan(0);
    expect(gain(at(110), 'take')).toBeGreaterThan(0);
    expect(gain(at(116), 'take')).toBeLessThan(0);
  });

  // Close positions that GNU Backgammon wouldn't double yet either.
  test.each(['..bbCbcbb...B...b..CBCB...', '.b.bbBb.c...Ba.cABCB..BA..'])('waits a little while anyone can still be hit: %s', (position) => {
    const advice = adviseOn(judge, position, FRESH);
    expect(gain(advice, 'double')).toBeLessThan(-0.01);
    expect(doublingTip(advice, FRESH, 'Red')).toBeUndefined();
  });

  test('knows the usual advice for matches', () => {
    const at = (value: number, ...needs: [number, number]) => adviseOn(judge, START, { value, owned: false, needs });
    // Needing two each, doubling is right almost at once. After the Crawford game, whoever's behind doubles at once.
    expect(gain(at(1, 2, 2), 'double')).toBeGreaterThan(0);
    expect(gain(at(1, 3, 1), 'double')).toBeGreaterThan(0.05);
    expect(gain(at(1, 7, 7), 'double')).toBeLessThan(-0.1);
    expect(doublingTip(at(1, 3, 1), { value: 1, owned: false, needs: [3, 1] }, 'Red')).toMatchObject({ best: 'double', why: expect.stringContaining('risks nothing') });
  });

  test('match chances are fair to both sides', () => {
    for (let a = 1; a <= 7; a++) {
      for (let b = 1; b <= 7; b++) {
        const [mine, theirs] = [worthOf({ ...FRESH, needs: [a, b] }), worthOf({ ...FRESH, needs: [b, a] })];
        for (const points of [1, 2, 3, 4, 6]) expect(mine(points) + theirs(-points)).toBeCloseTo(1, 5);
        expect(mine(2)).toBeGreaterThanOrEqual(mine(1));
        expect(mine(1)).toBeGreaterThan(mine(-1));
      }
    }
  });

  const blitz = board({ 6: 4, 5: 2, 4: 2, 8: 3, 13: 3, 24: 1 }, { 25: 2, 13: 5, 8: 3, 6: 5 });
  test('says why', () => {
    const last = adviseOn(judge, board({ 4: 1, 1: 1 }, { 1: 1 }), FRESH);
    expect(doublingTip(last, FRESH, 'the computer')).toEqual({ title: 'Time to double', best: 'double', why: 'You win about 81% of the time from here. That’s enough that the computer should drop, so you’d win 1 point now instead of risking it.' });
    expect(answeringTip(last, FRESH)).toMatchObject({ title: 'Drop it', best: 'drop', why: expect.stringMatching(/^You win about 19% .* would need about 2\d%\. Better to lose 1 point than play on for 2 points\.$/) });
    const start = adviseOn(judge, START, FRESH);
    expect(doublingTip(start, FRESH, 'Red')).toBeUndefined();
    expect(objection(start, FRESH, 'Red')).toMatchObject({ title: 'Too early to double', best: 'roll', why: expect.stringMatching(/only Red could double next\. It would cost about 0\.\d\d points a game\.$/) });
    expect(answeringTip(start, FRESH)).toMatchObject({ title: 'Take it', best: 'take' });
    const good = adviseOn(judge, blitz, FRESH);
    expect(doublingTip(good, FRESH, 'Red')).toMatchObject({ title: 'Too good to double', best: 'roll', why: expect.stringContaining('gammon') });
    expect(answeringTip(good, FRESH)).toMatchObject({ best: 'drop', why: expect.stringContaining('lose a gammon') });
    expect(answeringTip(last, { ...FRESH, needs: [1, 3] }).why).toContain('nothing to lose');
  });

  test('the computer follows it on Hard, and is never wildly wrong below that', () => {
    const chances = [0, 0.5, 0.999];
    const start = adviseOn(judge, START, FRESH);
    const good = adviseOn(judge, blitz, FRESH);
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (const chance of chances) {
        expect(decide(start, 'double', level, chance)).toBe(false);
        expect(decide(start, 'take', level, chance)).toBe(true);
        expect(decide(good, 'take', level, chance)).toBe(false);
      }
    }
    expect(advise(judge, Int8Array.from(Array(26).fill(0).with(1, 1).with(24, -1)), FRESH).win).toBeCloseTo(1);
  });
});
