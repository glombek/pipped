/** Checks the app's own engine against wildbg: legal results, the networks' answers, and looking ahead. */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { decode, encode } from '../src/core/position.ts';
import { results, turned } from '../src/engine/moves.ts';
import { FILE, Judge } from '../src/engine/net.ts';
import { lookAhead } from '../src/engine/player.ts';

const [count = '2000', seed = '1', binary = 'generator/target/release/pipped-generator'] = process.argv.slice(2);
const child = spawn(binary, ['fixtures', '--count', count, '--seed', seed, '--nets', 'engine/neural-nets'], { stdio: ['ignore', 'pipe', 'inherit'] });
const judge = new Judge(new Uint8Array(readFileSync(`public/${FILE}`)).buffer);
let checked = 0;
let wrong = 0;
let [furthest, furthestAhead] = [0, 0];
for await (const line of createInterface({ input: child.stdout })) {
  const [position, dice, legal, glance, ahead] = line.split(' ') as [string, string, string, string, string];
  const pips = Int8Array.from(decode(position));
  const ours = results(pips, Number(dice[0]), Number(dice[1])).map((p) => encode([...p])).sort().join();
  if (ours !== legal && wrong++ < 5) console.error(`${position} ${dice}\n  ours   ${ours}\n  wildbg ${legal}`);
  furthest = Math.max(furthest, Math.abs(judge.equity(pips) - Number(glance)));
  furthestAhead = Math.max(furthestAhead, Math.abs(-lookAhead(judge, turned(pips)) - Number(ahead)));
  checked++;
}
console.log(`${checked} positions, ${wrong} with different results. Furthest apart: ${furthest.toFixed(5)}, or ${furthestAhead.toFixed(5)} looking ahead`);
// The packed networks are rounded to 16 bits, so tiny differences are expected.
if (wrong > 0 || checked !== Number(count) || Math.max(furthest, furthestAhead) > 0.005) process.exit(1);
