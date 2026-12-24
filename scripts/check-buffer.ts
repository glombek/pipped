/** Fails when challenges are running out, so a broken schedule gets noticed. Usage: check-buffer.ts <days> */
import { readFileSync } from 'node:fs';
import { numberOn } from '../src/core/dates.ts';

const wanted = Number(process.argv[2] ?? 30);
const { launch, last } = JSON.parse(readFileSync('public/challenges/on-a-roll/index.json', 'utf8'));
const left = last - numberOn(new Date().toISOString().slice(0, 10), launch);
console.log(`${left} days of challenges left`);
if (left < wanted) {
  console.error(`That is under ${wanted}. Check why the generate workflow isn't keeping up.`);
  process.exit(1);
}
