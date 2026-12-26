/**
 * Asks whether Bear off is more than a simple rule: scores a few with the app's own scoring.
 * Usage: bear-off-report.ts <folder of challenges, or JSON lines from `bear-study`>...
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { RED_BAR, decode } from '../src/core/position.ts';
import { SCORING, pointsFor } from '../src/core/scoring.ts';

/** Equity and win chance in thousandths. */
interface Move { equity: number; win: number; off: number; shots: number; hits: boolean }

const load = (path: string): Move[][] => {
  const theirBar = (position: string): number => decode(position)[RED_BAR]!;
  const moves = (before: string, rows: [string, number, number, number, number][]): Move[] =>
    rows.map(([after, equity, win, off, shots]) => ({ equity, win, off, shots, hits: theirBar(after) < theirBar(before) }));
  if (!statSync(path).isDirectory()) {
    const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return lines.map((d) => moves(d.position, d.rows).map((m) => ({ ...m, equity: Math.round(m.equity * 1000), win: Math.round(m.win * 1000) })));
  }
  const files = readdirSync(path).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b));
  return files.flatMap((f) => JSON.parse(readFileSync(`${path}/${f}`, 'utf8')).decisions.map((d: any) => moves(d.position, d.results)));
};

/** Lower is better, compared in order. Moves that tie are averaged. */
const STRATEGIES: Record<string, (m: Move, safest: number) => number[]> = {
  'most off': (m) => [-m.off],
  'fewest shots': (m) => [m.shots],
  'most off, then fewest shots': (m) => [-m.off, m.shots],
  'fewest shots, then most off': (m) => [m.shots, -m.off],
  'most off up to 11 shots': (m) => [Math.max(11, m.shots), -m.off, m.shots],
  'most off up to 13 shots': (m) => [Math.max(13, m.shots), -m.off, m.shots],
  'hit, then safest, then most off': (m) => [-Number(m.hits), m.shots, -m.off],
  'hit, then most off within 2 of safest': (m, safest) => [-Number(m.hits), Math.max(safest + 2, m.shots), -m.off, m.shots],
  'one off, then fewest shots': (m) => [Math.abs(m.off - 1), m.shots],
  random: () => [0],
};
const compare = (a: number[], b: number[]): number => a.map((x, i) => x - b[i]!).find((d) => d !== 0) ?? 0;
function picks(moves: Move[], strategy: (m: Move, safest: number) => number[]): Move[] {
  const safest = Math.min(...moves.map((m) => m.shots));
  const key = (m: Move) => strategy(m, safest);
  const best = moves.map(key).sort(compare)[0]!;
  return moves.filter((m) => compare(key(m), best) === 0);
}
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const pct = (n: number, of: number): string => `${Math.round((100 * n) / of)}%`;
/** Suggested for this game. Every loss is winning chance here, so 100 is five percentage points. */
const SUGGESTED = { bestUpTo: 20, smallUpTo: 100, blunderUpTo: 250, zeroFrom: 300 };
type Lines = Record<keyof typeof SUGGESTED, number>;
const points = ({ bestUpTo, zeroFrom }: Lines) => (loss: number): number => 100 * Math.min(1, Math.max(0, (zeroFrom - loss) / (zeroFrom - bestUpTo)));
/** Shares of each mark, from best to big blunder. */
const marks = ({ bestUpTo, smallUpTo, blunderUpTo }: Lines, losses: number[][]): string =>
  [[-1, bestUpTo], [bestUpTo, smallUpTo], [smallUpTo, blunderUpTo], [blunderUpTo, Infinity]]
    .map(([over, upTo]) => pct(mean(losses.map((l) => mean(l.map((x) => +(x > over! && x <= upTo!))))), 1)).join(' ');

function report(decisions: Move[][]): void {
  const n = decisions.length;
  const loss = (d: Move[], m: Move) => d[0]!.equity - m.equity;
  console.log(`${n} decisions, ${mean(decisions.map((d) => d.length)).toFixed(1)} moves each`);
  console.log('strategy | points now | points as suggested | marks now | marks as suggested | mean loss');
  for (const [name, key] of Object.entries(STRATEGIES)) {
    const each = decisions.map((d) => picks(d, key).map((m) => loss(d, m)));
    const row = [pointsFor, points(SUGGESTED)].map((f) => mean(each.map((l) => mean(l.map(f)))).toFixed(0));
    console.log(`${name.padEnd(38)} | ${row.join(' | ')} | ${marks(SCORING, each)} | ${marks(SUGGESTED, each)} | ${mean(each.map(mean)).toFixed(0)}`);
  }
  const off = (d: Move[]) => Math.max(...d.map((m) => m.off));
  const safest = (d: Move[]) => Math.min(...d.map((m) => m.shots));
  const tradeoffs = decisions.filter((d) => Math.min(...picks(d, (m) => [-m.off]).map((m) => m.shots)) > safest(d));
  const bold = tradeoffs.filter((d) => d[0]!.shots > safest(d));
  const most = tradeoffs.filter((d) => d[0]!.off === off(d));
  console.log(`trade-offs: ${pct(tradeoffs.length, n)}; of those, best move is not the safest: ${pct(bold.length, tradeoffs.length)}, takes the most off: ${pct(most.length, tradeoffs.length)}`);
  const count = (test: (m: Move) => string) => {
    const seen = new Map<string, number>();
    for (const d of decisions) seen.set(test(d[0]!), (seen.get(test(d[0]!)) ?? 0) + 1);
    return [...seen].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${pct(c, n)}`).join(', ');
  };
  console.log(`best moves by checkers off: ${count((m) => `${m.off}`)}; by shots left: ${count((m) => `${m.shots}`)}; hitting: ${count((m) => (m.hits ? 'yes' : 'no'))}`);
  console.log(`marks if every wrong move were as likely: ${marks(SCORING, decisions.map((d) => d.slice(1).map((m) => loss(d, m))))} now, ${marks(SUGGESTED, decisions.map((d) => d.slice(1).map((m) => loss(d, m))))} as suggested`);
  const wrong = decisions.flatMap((d) => d.slice(1).map((m) => loss(d, m))).sort((a, b) => a - b);
  const seconds = decisions.filter((d) => d.length > 1).map((d) => loss(d, d[1]!)).sort((a, b) => a - b);
  const at = (xs: number[]) => [0.1, 0.25, 0.5, 0.75, 0.9].map((q) => xs[Math.floor(q * xs.length)]).join(' ');
  console.log(`loss of a wrong move, 10/25/50/75/90%: ${at(wrong)}; of the second best: ${at(seconds)}`);
}

for (const path of process.argv.slice(2)) {
  console.log(`\n${path}`);
  report(load(path));
}
