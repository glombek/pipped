import { decode } from '../core/position.ts';
import { TOP, type Stake } from '../game/cube.ts';
import { results, turned } from './moves.ts';
import type { Chances, Judge, Pips } from './net.ts';

/**
 * When to double, and when to accept. Everything is from the side of the player who might double,
 * before they roll. Each of their rolls is played out, and what follows is judged as a mix of two
 * extremes: a cube that's never turned again, and one always turned at the perfect moment.
 */

/** How near to perfectly the cube gets used. Around two thirds is usual. Higher while anyone can still be hit, which
 * makes for fewer early doubles: that agreed better with GNU Backgammon, in a comparison run apart from this project. */
const EFFICIENCY = { contact: 0.74, race: 0.68 } as const;

/** Whether the two sides have still to pass each other. */
const inContact = (position: Pips): boolean => position.findLastIndex((n) => n > 0) > position.findIndex((n) => n < 0);

/** Chances of winning a match, in percent, by the points each player still needs, from 1 to 7. Kit Woolsey's table. */
const MATCH = [
  [50, 70, 75, 83, 85, 90, 91],
  [30, 50, 60, 68, 75, 81, 85],
  [25, 40, 50, 59, 66, 71, 76],
  [17, 32, 41, 50, 58, 64, 70],
  [15, 25, 34, 42, 50, 57, 63],
  [10, 19, 29, 36, 43, 50, 56],
  [9, 15, 24, 30, 37, 44, 50],
];
/** The same for the player behind when the other needs 1 and the game without doubling has been played. From Tom Keith's table. */
const BEHIND = [50, 49, 30, 29, 17, 16.5, 10];

/** What winning (or, below 0, losing) some points is worth to the doubler: the points themselves, or the chance of winning the match. */
type Worth = (points: number) => number;

export function worthOf({ needs }: Stake): Worth {
  if (!needs) return (points) => points;
  const after = Math.min(...needs) === 1;
  return (points) => {
    const [mine, theirs] = [needs[0] - Math.max(0, points), needs[1] + Math.min(0, points)];
    if (mine <= 0) return 1;
    if (theirs <= 0) return 0;
    if (after && theirs === 1) return BEHIND[mine - 1]! / 100;
    if (after && mine === 1) return 1 - BEHIND[theirs - 1]! / 100;
    return MATCH[mine - 1]![theirs - 1]! / 100;
  };
}

type Knot = readonly [win: number, worth: number];

function along(knots: readonly Knot[], win: number): number {
  const i = Math.max(1, knots.findIndex(([x]) => x >= win));
  const [[x0, y0], [x1, y1]] = [knots[i - 1]!, knots[i] ?? knots.at(-1)!];
  return x1 === x0 ? y1 : y0 + ((y1 - y0) * (win - x0)) / (x1 - x0);
}

/** The chance of winning at which a line reaches a height. */
function reach(knots: readonly Knot[], height: number): number {
  for (let i = 1; i < knots.length; i++) {
    const [[x0, y0], [x1, y1]] = [knots[i - 1]!, knots[i]!];
    if (y1 >= height) return y1 === y0 ? x1 : Math.max(0, x0 + ((x1 - x0) * (height - y0)) / (y1 - y0));
  }
  return 1;
}

/** 1 for the doubler, -1 for the other player, 0 for nobody. */
type Owner = 1 | -1 | 0;

class Prospects {
  #worth: Worth;
  #needs: [number, number];
  /** How often a win is a gammon or a backgammon, then the same for losses. */
  #extra: [number, number][];
  #efficiency: number;

  constructor(stake: Stake, worth: Worth, efficiency: number, [w, wg, wb, l, lg, lb]: Chances) {
    this.#efficiency = efficiency;
    this.#worth = worth;
    this.#needs = stake.needs ?? [Infinity, Infinity];
    const [win, lose] = [w + wg + wb, l + lg + lb];
    this.#extra = [win > 0 ? [wg / win, wb / win] : [0, 0], lose > 0 ? [lg / lose, lb / lose] : [0, 0]];
  }

  /** Worth of a win (1) or a loss (-1) with the cube at a value. */
  #end(side: 1 | -1, value: number): number {
    const [gammon, backgammon] = this.#extra[side === 1 ? 0 : 1]!;
    const w = (times: number) => this.#worth(side * value * times);
    return w(1) * (1 - gammon - backgammon) + w(2) * gammon + w(3) * backgammon;
  }

  can = (side: 1 | -1, value: number, owner: Owner): boolean => value < TOP && owner !== -side && value < this.#needs[side === 1 ? 0 : 1];

  /** Worth against the chance of winning, with doubles always made just as the other player is about to give up. */
  #perfect(value: number, owner: Owner): Knot[] {
    const knots: Knot[] = [[0, this.#end(-1, value)]];
    if (this.can(-1, value, owner)) knots.push([reach(this.#perfect(2 * value, 1), this.#worth(-value)), this.#worth(-value)]);
    if (this.can(1, value, owner)) {
      const at = reach(this.#perfect(2 * value, -1), this.#worth(value));
      if (at > knots.at(-1)![0]) knots.push([at, this.#worth(value)]);
    }
    return [...knots, [1, this.#end(1, value)]];
  }

  at(win: number, value: number, owner: Owner): number {
    const never = along([[0, this.#end(-1, value)], [1, this.#end(1, value)]], win);
    return this.#efficiency * along(this.#perfect(value, owner), win) + (1 - this.#efficiency) * never;
  }

  /** How fast the worth of an accepted double grows with the chance of winning. */
  slope(win: number, value: number): number {
    const [low, high] = [Math.max(0, win - 0.02), Math.min(1, win + 0.02)];
    return (this.at(high, 2 * value, -1) - this.at(low, 2 * value, -1)) / (high - low);
  }

  /** The other player is about to roll, and doubles first if that's best. */
  theirs(win: number, value: number, owner: Owner): number {
    const roll = this.at(win, value, owner);
    if (!this.can(-1, value, owner)) return roll;
    return Math.min(roll, Math.max(this.at(win, 2 * value, 1), this.#worth(-value)));
  }
}

const winning = ([w, wg, wb]: Chances): number => w + wg + wb;

export interface Advice {
  /** The doubler's chances from 0 to 1: of winning, of winning a gammon or more, and of losing one. */
  win: number;
  gammons: number;
  gammoned: number;
  /** Points for the doubler, or in a match their chance of winning it: if they roll, if a double is accepted, and if it isn't. */
  roll: number;
  take: number;
  drop: number;
  /** Turns any difference between those into points a game with the cube at 1, as `SCORING` counts. */
  scale: number;
  /** The least the other player must win for accepting to be right. */
  needed: number;
  /** Of the 36 rolls, how many leave the other player too far behind to accept next time. */
  losers: number;
}

export function advise(judge: Judge, position: Pips, stake: Stake): Advice {
  const { value } = stake;
  const worth = worthOf(stake);
  const owner: Owner = stake.owned ? 1 : 0;
  const efficiency = EFFICIENCY[inContact(position) ? 'contact' : 'race'];
  const total: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  const sum = { roll: 0, take: 0, losers: 0 };
  for (let a = 1; a <= 6; a++) {
    for (let b = a; b <= 6; b++) {
      let least = Infinity;
      let after = position;
      for (const end of results(position, a, b)) {
        const theirs = turned(end);
        const equity = judge.equity(theirs);
        if (equity >= least) continue;
        least = equity;
        after = theirs;
      }
      const [w, wg, wb, l, lg, lb] = judge.chances(after);
      const mine: Chances = [l, lg, lb, w, wg, wb];
      const win = winning(mine);
      const next = new Prospects(stake, worth, efficiency, mine);
      const times = a === b ? 1 : 2;
      mine.forEach((chance, i) => (total[i]! += (chance * times) / 36));
      sum.roll += (next.theirs(win, value, owner) * times) / 36;
      sum.take += (next.theirs(win, 2 * value, -1) * times) / 36;
      if (next.at(win, 2 * value, -1) >= worth(value)) sum.losers += times;
    }
  }
  const win = winning(total);
  // From how far the answer is from being a toss-up, so the two always agree.
  const spare = (sum.take - worth(value)) / new Prospects(stake, worth, efficiency, total).slope(win, value);
  return {
    win,
    gammons: total[1] + total[2],
    gammoned: total[4] + total[5],
    roll: sum.roll,
    take: sum.take,
    drop: worth(value),
    scale: 2 / (worth(value) - worth(-value)),
    needed: Math.min(1, Math.max(0, 1 - win + spare)),
    losers: sum.losers,
  };
}

export type Doubling = 'roll' | 'double';
export type Answering = 'take' | 'drop';

/** What the right choice gains over the other one, in points a game. Below 0 when it's the wrong choice. */
export const gain = ({ roll, take, drop, scale }: Advice, choice: Doubling | Answering): number =>
  scale * { double: Math.min(take, drop) - roll, roll: roll - Math.min(take, drop), take: drop - take, drop: take - drop }[choice];

/** How far the easier levels can misjudge the cube, in points a game. */
const DOUBT = { easy: 0.12, medium: 0.05, hard: 0 } as const;

/** The computer's own choice. `chance`, from 0 to 1, is how it misjudges this one. */
export function decide(advice: Advice, choice: 'double' | 'take', level: keyof typeof DOUBT, chance: number): boolean {
  const seems = gain(advice, choice) + (2 * chance - 1) * DOUBT[level];
  return choice === 'take' ? seems >= 0 : seems > 0 && advice.win > 0.5;
}

export const adviseOn = (judge: Judge, position: string, stake: Stake): Advice => advise(judge, Int8Array.from(decode(position)), stake);
