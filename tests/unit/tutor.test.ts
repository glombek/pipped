import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decode, encode, flip } from '../../src/core/position.ts';
import { Turn } from '../../src/core/rules.ts';
import { FILE, Judge } from '../../src/engine/net.ts';
import { choose } from '../../src/engine/player.ts';
import { cost, leading, look, weigh, type Way } from '../../src/engine/tutor.ts';
import { rolls } from '../../src/game/dice.ts';
import { START, outcome } from '../../src/game/match.ts';

const judge = new Judge(new Uint8Array(readFileSync(`public/${FILE}`)).buffer);
const pips = (text: string) => Int8Array.from(decode(text));
const way = (win: number, equity: number): Way => ({ end: `${win} ${equity}`, win, equity });

describe('the tutor', () => {
  test('agrees with the computer on Hard, and never faults its move', { timeout: 60_000 }, () => {
    let position = decode(START);
    const dice = rolls('tutor');
    for (let turn = 1; turn < 16; turn++) {
      const roll = dice.at(turn);
      const at = encode(position);
      const leads = leading(judge, at, roll);
      const best = encode([...choose(judge, pips(at), roll, 'hard', 0)]);
      const legal = new Turn(position, roll).results();
      expect(leads[0]!.end).toBe(best);
      for (const { end } of leads) expect(legal.has(end)).toBe(true);
      expect(weigh(leads, look(judge, best))).toMatchObject({ loss: 0, best: { end: best } });
      const ends = [...legal.keys()];
      const played = ends[Math.floor(dice.chance(turn) * ends.length)]!;
      const { loss, best: top, chosen } = weigh(leads, look(judge, played));
      expect(loss).toBeGreaterThanOrEqual(0);
      expect(top.equity).toBeGreaterThanOrEqual(chosen.equity);
      position = outcome(decode(played)) ? decode(START) : flip(decode(played));
    }
  });

  test('gives the odds for the player who moved', () => {
    // White has nearly finished, and Red has barely begun.
    const ahead = look(judge, '.b.................EE.E...');
    const behind = look(judge, encode(flip(decode('.b.................EE.E...'))));
    expect(ahead.win).toBeGreaterThan(0.95);
    expect(ahead.equity).toBeGreaterThan(0.9);
    expect(behind.win).toBeLessThan(0.05);
    expect(behind.equity).toBeLessThan(-0.9);
    expect(look(judge, '...................O......')).toMatchObject({ win: 1, equity: 2 });
  });

  test.each([START, '.cccbbb............CCCBBB.', '.B.a..c.c.b.Bd.A..BC.CB.b.'])('both sides’ chances come to one: %s', (at) => {
    // One is judged a roll ahead and the other at a glance, so they differ a little.
    const moved = look(judge, at);
    const next = judge.odds(pips(encode(flip(decode(at)))));
    expect(Math.abs(moved.win + next.win - 1)).toBeLessThan(0.05);
    expect(Math.abs(moved.equity + next.equity)).toBeLessThan(0.15);
    expect(next.equity).toBe(judge.equity(pips(encode(flip(decode(at))))));
  });

  test('a choice better than the leading ones is the best', () => {
    expect(weigh([way(0.5, 0.1)], way(0.52, 0.2))).toMatchObject({ loss: 0, best: { win: 0.52 } });
    expect(weigh([way(0.5, 0.1), way(0.4, 0)], way(0.4, 0))).toMatchObject({ loss: 100, best: { win: 0.5 } });
  });

  test.each([
    ['Win chance drops 5.0 points', way(0.5, 0.1), way(0.45, 0)],
    ['Win chance drops 1.0 points, and gammons cost even more', way(0.5, 0.2), way(0.49, 0.1)],
    ['Wins about as often, but gammons make it worse', way(0.5, 0.2), way(0.499, 0.1)],
    ['Wins more often, but gammons make it worse overall', way(0.5, 0.2), way(0.52, 0.1)],
  ])('%s', (words, best, chosen) => expect(cost(weigh([best], chosen))).toBe(words));
});
