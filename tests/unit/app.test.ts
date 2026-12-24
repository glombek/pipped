import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { grade, parseChallenge } from '../../src/challenges/challenge.ts';
import { ON_A_ROLL } from '../../src/challenges/games.ts';
import { cleanName, decodeResult, encodeResult, linkedNumber, shareText } from '../../src/challenges/share.ts';
import { Store, isFinished } from '../../src/challenges/store.ts';
import { dayOf, localDay, numberOn } from '../../src/core/dates.ts';
import { decode, encode } from '../../src/core/position.ts';
import { Turn } from '../../src/core/rules.ts';
import { markFor, pointsFor, totalScore } from '../../src/core/scoring.ts';

const folder = 'public/challenges/on-a-roll';
const LAUNCH = '2026-12-24';
const SAMPLE = [0, 10, 50, 0, 170, 20, 0, 80];

describe('scoring', () => {
  test('marks and points at the edges', () => {
    expect([0, 20, 21, 80, 81, 150, 151].map(markFor)).toEqual(['best', 'best', 'small', 'small', 'blunder', 'blunder', 'big']);
    expect([0, 20, 135, 250, 999].map(pointsFor)).toEqual([100, 100, 50, 0, 0]);
  });
  test('the example in the plan', () => expect(totalScore(SAMPLE)).toBe(87));
  test('100 only without a mistake', () => {
    expect(totalScore(Array(8).fill(20))).toBe(100);
    expect(totalScore([21, 0, 0, 0, 0, 0, 0, 0])).toBe(99);
  });
});

describe('dates', () => {
  test('count calendar days, through clock changes and leap years', () => {
    expect(numberOn(LAUNCH, LAUNCH)).toBe(1);
    for (let n = 1; n < 900; n++) expect(numberOn(dayOf(n, LAUNCH), LAUNCH)).toBe(n);
    expect(dayOf(numberOn('2028-02-28', LAUNCH) + 1, LAUNCH)).toBe('2028-02-29');
  });
  test.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Europe/London', 'America/New_York', 'Australia/Lord_Howe'])(
    'use the local calendar in %s, on days the clocks change too',
    (zone) => {
      const before = process.env.TZ;
      process.env.TZ = zone;
      try {
        for (const [m, d] of [[2, 14], [2, 28], [9, 31], [11, 24]] as const) {
          for (const hour of [0, 1, 2, 3, 12, 23]) {
            const pad = (n: number) => String(n).padStart(2, '0');
            expect(localDay(new Date(2027, m, d, hour, 59))).toBe(`2027-${pad(m + 1)}-${pad(d)}`);
          }
        }
      } finally {
        process.env.TZ = before;
      }
    },
  );
});

describe('sharing', () => {
  test('text', () => {
    expect(shareText(42, { losses: SAMPLE, name: 'Joe' }, 'https://pipped.joe.gl/on-a-roll')).toBe(
      [
        'Pipped: On a roll #42',
        '87/100',
        '⚪⚪⭕⚪🛑⚪⚪⭕',
        'https://pipped.joe.gl/on-a-roll?c=42#1.1.000a1e004q0k0028.Joe',
      ].join('\n'),
    );
    expect(shareText(1, { losses: Array(8).fill(0), name: '' }, 'x')).toContain('100/100 I’m on a roll!\n⚪⚪⚪⚪⚪⚪⚪⚪');
  });
  test('links made before blunders were split still open, with the new marks', () => {
    const { losses } = decodeResult('#1.1.mq3t34007f000s00.Joe')!;
    expect(totalScore(losses)).toBe(63);
    expect(shareText(1, { losses, name: '' }, 'x').split('\n')[2]).toBe('🛑🔴🔴⚪🛑⚪⭕⚪');
  });
  test('results round trip', () => {
    for (const name of ['', 'Priya', 'Zoë & Søren', '名前', '<img src=x>', 'a.b#c?d%']) {
      expect(decodeResult('#' + encodeResult({ losses: SAMPLE, name }))).toEqual({ losses: SAMPLE, name });
    }
    expect(decodeResult(encodeResult({ losses: Array(8).fill(6000), name: '' }))!.losses).toEqual(Array(8).fill(1295));
  });
  test.each(['', '#', '#1', '#1.1..', '#2.1.0000000000000000.', '#1.9.0000000000000000.', '#1.1.00000000000000.', '#1.1.000000000000000000.', '#1.1.00000000000000-1.', '#1.1.0000000000000000', '#1.1.0000000000000000.%', '#1.1.0000000000000000.%E0%A4', '#comment', '#1.1.0000000000000000.' + 'a'.repeat(5000)])(
    'ignores a broken result: %.40s',
    (fragment) => expect(decodeResult(fragment)).toBeUndefined(),
  );
  test('names are short and printable', () => {
    expect(cleanName('  a\u0000\n\u202Eb  ')).toBe('a b');
    expect([...cleanName('🎲'.repeat(50))]).toHaveLength(20);
  });
  test('challenge numbers', () => {
    expect(linkedNumber('?c=42')).toBe(42);
    for (const bad of ['', '?c=', '?c=0', '?c=-1', '?c=1.5', '?c=1e3', '?c=99999999', '?c=x']) expect(linkedNumber(bad)).toBeUndefined();
  });
});

describe('saving', () => {
  const memory = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), key: () => null, length: 0 };
  };
  const finish = (store: Store, n: number, day: string) =>
    store.save({ ...store.start(n, day), choices: Array(8).fill('x'), losses: Array(8).fill(0), rolls: Array(8).fill([1, 2]) });

  test('a streak needs each day played on its own day', () => {
    const store = new Store(memory(), ON_A_ROLL);
    expect(store.streak(5, LAUNCH)).toBe(0);
    for (const n of [2, 3, 4]) finish(store, n, dayOf(n, LAUNCH));
    expect(store.streak(4, LAUNCH)).toBe(3);
    expect(store.streak(5, LAUNCH)).toBe(3);
    expect(store.streak(6, LAUNCH)).toBe(0);
    finish(store, 1, dayOf(4, LAUNCH));
    expect(store.streak(4, LAUNCH)).toBe(3);
  });
  test('damaged or missing data is ignored', () => {
    const storage = memory();
    const store = new Store(storage, ON_A_ROLL);
    for (const bad of ['{', 'null', '[]', '{"schema":1}', '{"schema":2,"type":"on-a-roll","number":1}']) {
      storage.setItem('pipped:on-a-roll:1', bad);
      expect(store.load(1)).toBeUndefined();
    }
    finish(store, 1, LAUNCH);
    expect(isFinished(store.load(1)!)).toBe(true);
  });
  test('works when the browser refuses storage', () => {
    const refuse = () => { throw new Error('denied'); };
    const store = new Store({ getItem: refuse, setItem: refuse, key: refuse, length: 0 }, ON_A_ROLL);
    store.name = 'Joe';
    expect(store.name).toBe('Joe');
  });
});

const read = (n: number) => JSON.parse(readFileSync(`${folder}/${n}.json`, 'utf8'));

describe('challenge files', () => {
  const numbers = readdirSync(folder).filter((f) => /^\d+\.json$/.test(f)).map((f) => parseInt(f, 10));

  test.each(numbers)('#%i replays with the app’s own rules', (n) => {
    const challenge = parseChallenge(read(n), n, ON_A_ROLL);
    expect(challenge.date).toBe(dayOf(n, LAUNCH));
    for (const [i, decision] of challenge.decisions.entries()) {
      const legal = [...new Turn(decision.position, decision.dice).results().keys()].sort();
      expect(decision.outcomes.map((o) => o.position).sort()).toEqual(legal);
      expect(grade(decision, decision.outcomes[0]!.position)).toMatchObject({ loss: 0, mark: 'best', rank: 1 });
      const ranks = decision.outcomes.map((o) => grade(decision, o.position).rank);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      expect(ranks.at(-1)).toBeLessThanOrEqual(ranks.length);
      if (i < 7) expect(encode(decision.reply!.position)).toBe(encode(challenge.decisions[i + 1]!.position));
      expect(decode(encode(decision.position))).toEqual(decision.position);
    }
  });
  test('damaged ones are refused', () => {
    const n = numbers[0]!;
    const broken = (change: (c: any) => void) => () => {
      const c = read(n);
      change(c);
      parseChallenge(c, n, ON_A_ROLL);
    };
    expect(broken((c) => (c.schema = 2))).toThrow('newer version');
    expect(broken((c) => (c.type = 'blot'))).toThrow();
    expect(broken((c) => c.decisions.pop())).toThrow();
    expect(broken((c) => (c.decisions[0].dice = [0, 7]))).toThrow();
    expect(broken((c) => (c.decisions[3].position = c.decisions[6].position))).toThrow();
    expect(() => parseChallenge('<html>', n, ON_A_ROLL)).toThrow();
  });
});
