/** Fails if a branch changes a challenge that people may already have played. Usage: check-published.ts <base commit> */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { BEAR_OFF, BLOT, ON_A_ROLL } from '../src/challenges/games.ts';
import { dayOf, numberOn } from '../src/core/dates.ts';

const base = process.argv[2];
if (!base) throw new Error('Which commit should this be compared with?');
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });

const problems: string[] = [];
for (const { type, name } of [ON_A_ROLL, BLOT, BEAR_OFF]) {
  const folder = `public/challenges/${type}`;
  const now = JSON.parse(readFileSync(`${folder}/index.json`, 'utf8'));
  // Two days' grace, because somewhere it is already tomorrow.
  const open = numberOn(new Date().toISOString().slice(0, 10), now.launch) + 2;

  for (const line of git('diff', '--no-renames', '--name-status', `${base}...HEAD`, '--', folder).split('\n').filter(Boolean)) {
    const [status, file] = line.split('\t') as [string, string];
    const number = Number(/\/(\d+)\.json$/.exec(file)?.[1]);
    if (status !== 'A' && number <= open) problems.push(`${name} #${number} (${dayOf(number, now.launch)}) is published, so it can't change`);
  }
  const indexBefore = git('ls-tree', '--name-only', base, `${folder}/index.json`).trim();
  if (indexBefore) {
    const before = JSON.parse(git('show', `${base}:${indexBefore}`));
    if (before.launch !== now.launch) problems.push(`${name}'s launch date can’t change: it would renumber every challenge`);
  }
}
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('No published challenge has changed');
