import { OFF, RED_BAR, WHITE_BAR, encode, type Position } from './position.ts';

export type Dice = readonly [number, number];
export interface Step {
  from: number;
  /** 0 is borne off. */
  to: number;
  die: number;
  hit: boolean;
}

export function applyStep(position: Position, { from, to }: Pick<Step, 'from' | 'to'>): Position {
  const next = [...position];
  next[from]!--;
  if (to === OFF) return next;
  if (next[to]! < 0) {
    next[to] = 0;
    next[RED_BAR]!--;
  }
  next[to]!++;
  return next;
}

function stepsWith(position: Position, die: number): Step[] {
  const steps: Step[] = [];
  const furthest = position.findLastIndex((n) => n > 0);
  for (let from = furthest; from > 0; from--) {
    if (position[from]! <= 0) continue;
    if (position[WHITE_BAR]! > 0 && from !== WHITE_BAR) break;
    const to = from - die;
    if (to > 0) {
      if (position[to]! >= -1) steps.push({ from, to, die, hit: position[to] === -1 });
    } else if (furthest <= 6 && (to === 0 || from === furthest)) {
      steps.push({ from, to: OFF, die, hit: false });
    }
  }
  return steps;
}

function without(dice: readonly number[], die: number): number[] {
  const i = dice.indexOf(die);
  return dice.filter((_, j) => j !== i);
}

/**
 * One turn, playable a checker at a time. A step is offered only if it leads to a
 * complete legal turn, which enforces using both dice, or the higher one if only one fits.
 */
export class Turn {
  readonly start: Position;
  readonly dice: Dice;
  #memo = new Map<string, number>();
  #played: { step: Step; before: Position; remaining: number[] }[] = [];
  position: Position;
  remaining: number[];

  constructor(start: Position, dice: Dice) {
    this.start = this.position = start;
    this.dice = dice;
    this.remaining = dice[0] === dice[1] ? Array<number>(4).fill(dice[0]) : [...dice].sort((a, b) => b - a);
  }

  /** The most dice that can still be used. */
  #most(position: Position, dice: number[]): number {
    if (dice.length === 0) return 0;
    const key = encode(position) + dice.join('');
    let most = this.#memo.get(key);
    if (most === undefined) {
      most = 0;
      for (const die of new Set(dice)) {
        const rest = without(dice, die);
        for (const step of stepsWith(position, die)) {
          most = Math.max(most, 1 + this.#most(applyStep(position, step), rest));
          if (most === dice.length) break;
        }
      }
      this.#memo.set(key, most);
    }
    return most;
  }

  #options(position: Position, dice: number[]): Step[] {
    const most = this.#most(position, dice);
    if (most === 0) return [];
    const found = [...new Set(dice)].flatMap((die) =>
      stepsWith(position, die).filter(
        (step) => 1 + this.#most(applyStep(position, step), without(dice, die)) === most,
      ),
    );
    const highest = Math.max(...found.map((s) => s.die));
    const onlyOneFits = most === 1 && new Set(dice).size === 2;
    return onlyOneFits ? found.filter((s) => s.die === highest) : found;
  }

  options(): Step[] {
    return this.#options(this.position, this.remaining);
  }

  get played(): Step[] {
    return this.#played.map((p) => p.step);
  }

  get complete(): boolean {
    return this.options().length === 0;
  }

  play(step: Step): void {
    if (!this.options().some((o) => o.from === step.from && o.die === step.die)) throw new Error('Illegal move');
    this.#played.push({ step, before: this.position, remaining: this.remaining });
    this.position = applyStep(this.position, step);
    this.remaining = without(this.remaining, step.die);
  }

  undo(): boolean {
    const last = this.#played.pop();
    if (!last) return false;
    this.position = last.before;
    this.remaining = last.remaining;
    return true;
  }

  /**
   * Everywhere the checker on `from` can get to, including with several dice. If two routes
   * to the same place leave different positions, only single steps are offered, so nothing
   * is hit or missed by surprise.
   */
  destinations(from: number): Map<number, Step[]> {
    const routes = new Map<number, { path: Step[]; end: string }[]>();
    const walk = (position: Position, dice: number[], at: number, path: Step[]): void => {
      const steps = this.#options(position, dice)
        .filter((s) => s.from === at)
        .sort((a, b) => a.die - b.die);
      for (const step of steps) {
        const next = applyStep(position, step);
        const longer = [...path, step];
        const known = routes.get(step.to) ?? [];
        routes.set(step.to, [...known, { path: longer, end: encode(next) }]);
        if (step.to !== OFF) walk(next, without(dice, step.die), step.to, longer);
      }
    };
    walk(this.position, this.remaining, from, []);
    const result = new Map<number, Step[]>();
    for (const [to, found] of routes) {
      const shortest = found.reduce((a, b) => (b.path.length < a.path.length ? b : a));
      if (shortest.path.length === 1 || found.every((r) => r.end === shortest.end)) result.set(to, shortest.path);
    }
    return result;
  }

  /** Every legal finished position, each with one way of playing it. */
  results(): Map<string, Step[]> {
    const results = new Map<string, Step[]>();
    const seen = new Set<string>();
    const walk = (position: Position, dice: number[], path: Step[]): void => {
      const key = encode(position);
      if (seen.has(key + dice.join(''))) return;
      seen.add(key + dice.join(''));
      const options = this.#options(position, dice);
      if (options.length === 0 && !results.has(key)) results.set(key, path);
      for (const step of options) walk(applyStep(position, step), without(dice, step.die), [...path, step]);
    };
    walk(this.start, new Turn(this.start, this.dice).remaining, []);
    return results;
  }
}

/** Steps that lead from one position to another, or undefined if no legal turn does. */
export function findPlay(start: Position, dice: Dice, end: Position): Step[] | undefined {
  return new Turn(start, dice).results().get(encode(end));
}
