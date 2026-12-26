import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { awkwardRolls, bearResults, hittingRolls, reasons, shots, summary, threats } from '../../src/challenges/bear-off.ts';
import { grade, parseChallenge, type Decision } from '../../src/challenges/challenge.ts';
import { BEAR_OFF, BLOT, ON_A_ROLL } from '../../src/challenges/games.ts';
import { decodeResult, encodeResult, shareText } from '../../src/challenges/share.ts';
import { Store } from '../../src/challenges/store.ts';
import { decode, encode, type Position } from '../../src/core/position.ts';
import { Turn, type Dice } from '../../src/core/rules.ts';
import { round } from '../play.ts';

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

const { markFor, pointsFor, totalScore } = BEAR_OFF.scoring;

describe('its own scoring', () => {
  test('marks and points at the edges', () => {
    expect([0, 20, 21, 100, 101, 250, 251].map(markFor)).toEqual(['best', 'best', 'small', 'small', 'blunder', 'blunder', 'big']);
    expect([0, 20, 160, 299, 300, 999].map(pointsFor)).toEqual([100, 100, 50, 0, 0, 0]);
  });
  test('100 only without a mistake', () => {
    expect(totalScore([20, 0, 0, 0, 0])).toBe(100);
    expect(totalScore([21, 0, 0, 0, 0])).toBe(99);
  });
  test('the other games keep theirs', () => {
    for (const { scoring } of [ON_A_ROLL, BLOT]) expect([80, 81, 150, 151].map(scoring.markFor)).toEqual(['small', 'blunder', 'blunder', 'big']);
  });
});

describe('sharing', () => {
  const losses = [0, 100, 0, 200, 0];
  test('as the other games do', () => {
    expect(shareText(3, { losses, name: 'Joe' }, 'https://pipped.joe.gl/bear-off', BEAR_OFF).split('\n')).toEqual([
      'Pipped: Bear off #3', '81/100', '⚪⭕⚪🔴⚪', 'https://pipped.joe.gl/bear-off?c=3#1.1.002s005k00.Joe',
    ]);
    expect(shareText(3, { losses: [0, 0, 0, 0, 0], name: '' }, 'x', BEAR_OFF).split('\n')[1]).toBe('100/100');
  });
  test('links round trip, and trial ones are ignored', () => {
    const link = encodeResult({ losses, name: 'Zoë' }, BEAR_OFF.scoring);
    expect(decodeResult(`#${link}`, BEAR_OFF)).toEqual({ losses, name: 'Zoë' });
    expect(decodeResult(link.replace('1.1.', '1.0.'), BEAR_OFF)).toBeUndefined();
    expect(decodeResult(link)).toBeUndefined();
  });
  test.each(['', '#', '#1.1.0000.', '#1.1.000000000000.', '#1.1.00000000-1.', '#1.1.0000000000.%E0%A4', '#1.1.0000000000.' + 'a'.repeat(500)])('ignores a broken result: %.30s', (fragment) =>
    expect(decodeResult(fragment, BEAR_OFF)).toBeUndefined());
});

test('results are kept apart from other games’, and days in a row are its own', () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), key: () => null, length: 0 };
  const store = new Store(storage, BEAR_OFF);
  store.save({ ...store.start(1, '2026-12-24'), choices: ['x'], losses: [0], rolls: [[6, 5]] });
  expect([...map.keys()]).toEqual(['pipped:bear-off:1']);
  expect(store.load(1)?.losses).toEqual([0]);
  expect(store.streak(1, '2026-12-24')).toBe(0);
  const finish = (n: number, on: string) => store.save({ ...store.start(n, on), choices: Array(5).fill('x'), losses: [0, 0, 0, 0, 0], rolls: Array(5).fill([6, 5]) });
  finish(1, '2026-12-24');
  finish(2, '2026-12-25');
  expect(store.streak(2, '2026-12-24')).toBe(2);
  // Today can still be played. A day played late doesn't count.
  expect(store.streak(3, '2026-12-24')).toBe(2);
  finish(3, '2026-12-27');
  expect(store.streak(4, '2026-12-24')).toBe(0);
  expect(new Store(storage, ON_A_ROLL).streak(2, '2026-12-24')).toBe(0);
});

test('threats are red checkers behind one of White’s', () => {
  expect(threats(board({ 6: 2, 2: 1 }, { 0: 1, 4: 1, ...REST, 21: 3 }))).toEqual([0, 4]);
  expect(threats(board({ 3: 2 }, { 0: 1, 4: 1, ...REST, 21: 3 }))).toEqual([0]);
  expect(threats(board({ 3: 2 }, { 4: 1, ...REST }))).toEqual([]);
});

describe('explaining an answer', () => {
  /** One decision whose first result is best, scored however the test needs. */
  const graded = (white: Points, red: Points, dice: Dice, best: Points, chosen: Points, redAfter = red, loss = 200) => {
    const start = board(white, red);
    const outcome = (end: Points, theirs: Points, equity: number) => {
      const position = encode(board(end, theirs));
      const { off, shots: hit } = bearResults(start, dice).get(position)!;
      return { position, equity, win: 500 + equity / 2, risk: { off, shots: hit } };
    };
    const decision: Decision = { position: start, dice, outcomes: [outcome(best, redAfter, loss), outcome(chosen, red, 0)] };
    return grade(decision, decision.outcomes[1]!.position, BEAR_OFF.scoring);
  };
  const B = [{ 6: 2, 5: 2, 4: 2 }, BAR, [5, 4] as Dice, { 6: 2, 4: 2, 1: 1 }, { 6: 2, 5: 1, 4: 1 }] as const;

  test('says what each move did', () => {
    const g = graded(...B);
    expect(summary(g.chosen, g.chosenSteps)).toBe('2 off, 26 in 36 chance of being hit');
    expect(summary(g.best, g.bestSteps)).toBe('1 off, 11 in 36 chance of being hit');
  });
  test('adds nothing when the numbers show it', () => expect(reasons(graded(...B))).toEqual([]));
  test('counts awkward rolls when the numbers are the same', () => {
    // Neither takes any off or leaves anything to hit, but one is harder to clear next time.
    const g = graded({ 5: 2, 4: 2, 3: 2, 2: 2 }, BAR, [2, 1], { 4: 3, 3: 3, 2: 2 }, { 5: 2, 3: 3, 2: 3 });
    expect([g.chosen, g.best].map((o) => awkwardRolls(decode(o.position)))).toEqual([20, 12]);
    expect(reasons(g)).toEqual(['If Red stays put, 20 of your next 36 rolls will force you to leave a checker open. After the best move, only 12 will.']);
  });
  test('says when the best move hits', () => {
    const red = { 3: 1, ...REST };
    const g = graded({ 5: 2, 4: 2, 2: 2 }, red, [2, 1], { 5: 1, 4: 2, 3: 1, 2: 1, 1: 1 }, { 5: 2, 4: 2, 1: 1 }, { 0: 1, ...REST });
    expect(summary(g.best, g.bestSteps)).toMatch(/^0 off, hits Red, \d+ in 36 chance of being hit$/);
    expect(reasons(g)[0]).toBe('The best move hits a red checker, which has to start again from the bar.');
  });
  test('says nothing about a move as good as the best', () => expect(reasons(graded(...B, BAR, 20))).toEqual([]));
});

describe('the published rounds', () => {
  const folder = `public/challenges/${BEAR_OFF.type}`;
  const { last } = JSON.parse(readFileSync(`${folder}/index.json`, 'utf8'));
  const rounds = Array.from({ length: last }, (_, i) => i + 1);

  test.each(rounds)('#%i replays with the app’s own rules, and every reason given is true', (n) => {
    for (const decision of round(n).decisions) {
      const legal = bearResults(decision.position, decision.dice);
      expect(decision.outcomes.map((o) => o.position).sort()).toEqual([...legal.keys()].sort());
      expect(decision.reply?.steps.some((s) => s.hit) ?? false).toBe(false);
      for (const { position, risk } of decision.outcomes) {
        const { off, shots: hit } = legal.get(position)!;
        expect(risk).toEqual({ off, shots: hit });
        const g = grade(decision, position, BEAR_OFF.scoring);
        const [mine, best] = [g.chosen, g.best];
        const said = reasons(g).join(' ');
        const numbers = /^.*?(\d+) of your next 36 rolls.*, (none|only (\d+)) will\.$/.exec(said);
        if (numbers) expect([Number(numbers[1]), Number(numbers[3] ?? 0)]).toEqual([mine, best].map((o) => awkwardRolls(decode(o.position))));
        // Red's checkers on the bar count below zero, and some may be there already.
        const barred = (o: { position: string }) => -decode(o.position)[0]!;
        const more = g.mark !== 'best' && barred(best) > barred(mine);
        expect(/hits (a|more than one) red checker/.exec(said)?.[1]).toBe(!more ? undefined : barred(best) + decision.position[0]! > 1 ? 'more than one' : 'a');
        // Whatever costs something either shows in the numbers or gets a reason.
        if (g.mark !== 'best' && best.risk!.off <= off && best.risk!.shots >= hit) expect(said).not.toBe('');
      }
    }
  });
  test('damaged ones are refused', () => {
    const broken = (change: (results: any[]) => void) => () => {
      const file = JSON.parse(readFileSync(`${folder}/1.json`, 'utf8'));
      change(file.decisions[0].results);
      parseChallenge(file, 1, BEAR_OFF);
    };
    expect(broken(() => undefined)).not.toThrow();
    expect(broken((r) => (r[0] = r[0].slice(0, 3)))).toThrow('damaged');
    expect(broken((r) => (r[0][3] = 5))).toThrow('damaged');
    expect(broken((r) => (r[0][4] = 37))).toThrow('damaged');
    expect(broken((r) => (r[0][4] = '<b>'))).toThrow('damaged');
  });
  test('the example in the help isn’t from any of them', () => {
    const example = encode(board({ 6: 2, 5: 2, 4: 2 }, BAR));
    for (const n of rounds) for (const { position } of round(n).decisions) expect(encode(position)).not.toBe(example);
  });
});
