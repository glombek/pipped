import { OFF, WHITE_BAR } from './position.ts';
import type { Step } from './rules.ts';

const name = (at: number, bearingOff: boolean) =>
  bearingOff && at === OFF ? 'off' : at === WHITE_BAR ? 'bar' : String(at);

/** Standard notation, such as `13/7*, 8/7` or `6/4(2)`. */
export function notation(steps: readonly Step[]): string {
  // Join up steps by the same checker, unless it hit something on the way.
  const moves: { from: number; to: number; hit: boolean }[] = [];
  for (const { from, to, hit } of [...steps].sort((a, b) => b.from - a.from)) {
    const earlier = moves.find((m) => m.to === from && !m.hit && m.to !== OFF);
    if (earlier) Object.assign(earlier, { to, hit });
    else moves.push({ from, to, hit });
  }
  const texts = moves.map((m) => `${name(m.from, false)}/${name(m.to, true)}${m.hit ? '*' : ''}`);
  // A repeat of a hitting move can't hit again, so compare without the star.
  const counted = new Map<string, { text: string; count: number }>();
  for (const text of texts) {
    const key = text.replace('*', '');
    const entry = counted.get(key);
    if (entry) entry.count++;
    else counted.set(key, { text, count: 1 });
  }
  return [...counted.values()].map(({ text, count }) => (count > 1 ? `${text}(${count})` : text)).join(', ') || 'no move';
}
