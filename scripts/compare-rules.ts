/** Checks the app's rules against wildbg: every random position must allow exactly the same results. */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { decode } from '../src/core/position.ts';
import { Turn } from '../src/core/rules.ts';

const [count = '100000', seed = '1', binary = 'generator/target/release/pipped-generator'] = process.argv.slice(2);
const child = spawn(binary, ['fixtures', '--count', count, '--seed', seed], { stdio: ['ignore', 'pipe', 'inherit'] });
let checked = 0;
let wrong = 0;
for await (const line of createInterface({ input: child.stdout })) {
  const [position, dice, results] = line.split(' ') as [string, string, string];
  const ours = [...new Turn(decode(position), [Number(dice[0]), Number(dice[1])]).results().keys()].sort().join();
  checked++;
  if (ours !== results && wrong++ < 5) console.error(`${position} ${dice}\n  ours   ${ours}\n  wildbg ${results}`);
}
console.log(`${checked} positions, ${wrong} different`);
if (wrong > 0 || checked !== Number(count)) process.exit(1);
