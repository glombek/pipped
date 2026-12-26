/** Fails when challenges are running out, so a broken schedule gets noticed. Usage: check-buffer.ts <days> */
import { readFileSync } from 'node:fs';
import { BEAR_OFF, BLOT, ON_A_ROLL } from '../src/challenges/games.ts';
import { numberOn } from '../src/core/dates.ts';

const wanted = Number(process.argv[2] ?? 30);
for (const { type, name } of [ON_A_ROLL, BLOT, BEAR_OFF]) {
  const { launch, last } = JSON.parse(readFileSync(`public/challenges/${type}/index.json`, 'utf8'));
  const left = last - numberOn(new Date().toISOString().slice(0, 10), launch);
  console.log(`${name}: ${left} days left`);
  if (left < wanted) {
    console.error(`That is under ${wanted}. Check why the generate workflow isn't keeping up.`);
    process.exitCode = 1;
  }
}
