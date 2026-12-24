/** Plays the computer against itself, to check that the levels differ: `node scripts/tournament.ts hard medium 500 [seed]` */
import { readFileSync } from 'node:fs';
import { decode } from '../src/core/position.ts';
import { turned } from '../src/engine/moves.ts';
import { FILE, Judge } from '../src/engine/net.ts';
import { choose, type Level } from '../src/engine/player.ts';
import { START } from '../src/game/match.ts';
import { rolls } from '../src/game/dice.ts';

const [one = 'medium', two = 'easy', count = '500', seed = '1'] = process.argv.slice(2) as Level[];
const judge = new Judge(new Uint8Array(readFileSync(`public/${FILE}`)).buffer);
let won = 0;
let sum = 0;
let squares = 0;
let turns = 0;
for (let game = 0; game < Number(count); game++) {
  // Each pair of games uses the same dice with the sides swapped.
  const dice = rolls(`tournament ${seed} ${game >> 1}`);
  const first = (game & 1) === 0;
  let pips = Int8Array.from(decode(START));
  for (let turn = 0; ; turn++) {
    const mine = (turn % 2 === 0) === first;
    const roll = dice.at(turn);
    pips = turned(choose(judge, pips, roll, mine ? one : two, dice.chance(turn))) as typeof pips;
    if (pips.some((n) => n < 0)) continue;
    const points = -judge.equity(pips) * (mine ? 1 : -1);
    won += points > 0 ? 1 : 0;
    sum += points;
    squares += points * points;
    turns += turn + 1;
    break;
  }
}
const n = Number(count);
const mean = sum / n;
const error = Math.sqrt((squares / n - mean * mean) / n);
console.log(`${one} beat ${two} in ${won} of ${n} games: ${mean.toFixed(3)} points a game, give or take ${(2 * error).toFixed(3)}, ${(turns / n).toFixed(0)} turns each`);
