import type { Pips } from './net.ts';

/** A quicker version of the rules in `core/rules.ts`, for the computer to look ahead with. Tests keep the two the same. */

const key = (pips: Pips): string => String.fromCharCode(...pips.map((n) => n + 32));

function after(pips: Pips, die: number, found: Map<string, Pips>): void {
  let furthest = 25;
  while (furthest > 0 && pips[furthest]! <= 0) furthest--;
  // With a checker on the bar, nothing else can move.
  const until = furthest === 25 ? 25 : 1;
  for (let from = furthest; from >= until; from--) {
    if (pips[from]! <= 0) continue;
    const to = from - die;
    if (to > 0 ? pips[to]! < -1 : furthest > 6 || (to < 0 && from !== furthest)) continue;
    const next = pips.slice();
    next[from]!--;
    if (to > 0) {
      if (next[to] === -1) {
        next[to] = 0;
        next[0]!--;
      }
      next[to]!++;
    }
    found.set(key(next), next);
  }
}

function each(positions: Iterable<Pips>, die: number): Map<string, Pips> {
  const found = new Map<string, Pips>();
  for (const pips of positions) after(pips, die, found);
  return found;
}

/** Every position a turn can end in, from the point of view of the player who moves. */
export function results(pips: Pips, a: number, b: number): Pips[] {
  if (a === b) {
    let reached = [pips];
    for (let i = 0; i < 4; i++) {
      const next = each(reached, a);
      if (next.size === 0) break;
      reached = [...next.values()];
    }
    return reached;
  }
  const [high, low] = a > b ? [a, b] : [b, a];
  const highFirst = each([pips], high);
  const lowFirst = each([pips], low);
  const both = new Map([...each(highFirst.values(), low), ...each(lowFirst.values(), high)]);
  // Both dice if possible, else the higher one, else the lower one.
  for (const found of [both, highFirst, lowFirst]) if (found.size > 0) return [...found.values()];
  return [pips];
}

export function turned(pips: Pips): Pips {
  const other = new Int8Array(26);
  for (let i = 0; i < 26; i++) other[25 - i] = -pips[i]!;
  return other;
}
