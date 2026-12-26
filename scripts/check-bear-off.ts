/** Checks Bear off's files with the app's own rules, separately from the generator. Usage: check-bear-off.ts [folder] */
import { readFileSync } from 'node:fs';
import { parseChallenge } from '../src/challenges/challenge.ts';
import { bearResults, shots } from '../src/challenges/bear-off.ts';
import type { Game } from '../src/challenges/games.ts';
import { dayOf } from '../src/core/dates.ts';
import { decode } from '../src/core/position.ts';

const folder = process.argv[2] ?? 'public/challenges/bear-off';
const game: Game = { type: 'bear-off', name: 'Bear off', schema: 1, decisions: 5, answers: 5 };
const { launch, last, type } = JSON.parse(readFileSync(`${folder}/index.json`, 'utf8'));
if (type !== game.type) throw new Error('index.json is for another game');
let moves = 0;
for (let number = 1; number <= last; number++) {
  const file = JSON.parse(readFileSync(`${folder}/${number}.json`, 'utf8'));
  const fail = (i: number, why: string): never => { throw new Error(`${number}.json, decision ${i + 1}: ${why}`); };
  // Checks the shape, and that the stored replies are legal.
  const challenge = parseChallenge(file, number, game);
  if (challenge.date !== dayOf(number, launch)) fail(0, 'wrong date');
  challenge.decisions.forEach(({ position, dice, outcomes, reply }, i) => {
    const legal = bearResults(position, dice);
    if (new Set(outcomes.map((o) => o.position)).size !== outcomes.length || outcomes.length !== legal.size) fail(i, 'a move is missing or repeated');
    file.decisions[i].results.forEach(([key, equity, , off, hit]: [string, number, number, number, number], j: number) => {
      const fresh = legal.get(key) ?? fail(i, `${key} isn't legal`);
      if (fresh.off !== off || fresh.shots !== hit) fail(i, `${key} takes off ${fresh.off} and leaves ${fresh.shots} shots`);
      if (j > 0 && equity > outcomes[j - 1]!.equity) fail(i, 'not best first');
      moves++;
    });
    if (reply?.steps.some((s) => s.hit)) fail(i, 'the stored roll hits');
    if (shots(decode(outcomes[0]!.position)) === 36) fail(i, 'the best move can’t escape');
  });
}
console.log(`${last} challenges and ${moves} moves checked`);
