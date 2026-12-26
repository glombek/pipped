import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { BEAR_OFF, BLOT, ON_A_ROLL } from '../src/challenges/games.ts';
import { parseChallenge, type Decision } from '../src/challenges/challenge.ts';
import { decode } from '../src/core/position.ts';
import { findPlay } from '../src/core/rules.ts';

/** Where the tests serve the site. */
export const ROOT = `http://localhost:${process.env.E2E_PORT ?? 4173}/`;
export const LAUNCH_NOON = '2026-12-24T12:00:00';

export const challenge = (n: number) =>
  parseChallenge(JSON.parse(readFileSync(`public/challenges/on-a-roll/${n}.json`, 'utf8')), n, ON_A_ROLL);
export const puzzle = (n: number) =>
  parseChallenge(JSON.parse(readFileSync(`public/challenges/${BLOT.type}/${n}.json`, 'utf8')), n, BLOT).decisions[0]!;
export const round = (n: number) =>
  parseChallenge(JSON.parse(readFileSync(`public/challenges/${BEAR_OFF.folder}/${n}.json`, 'utf8')), n, BEAR_OFF);

/** Moves the checkers by tapping the board, a step at a time. */
export async function enterMove(page: Page, decision: Pick<Decision, 'position' | 'dice'>, position: string): Promise<void> {
  for (const { from, to } of findPlay(decision.position, decision.dice, decode(position))!) {
    const source = page.locator(`[data-place="${from}"]`);
    const target = page.locator(`[data-place="${to === 0 ? 'off' : to}"]`);
    await source.and(page.locator(':enabled')).waitFor();
    if (!/Selected$/.test((await source.getAttribute('aria-label')) ?? '')) await source.click();
    await target.click();
  }
}

export async function playMove(page: Page, decision: Pick<Decision, 'position' | 'dice'>, position: string): Promise<void> {
  await enterMove(page, decision, position);
  await page.getByRole('button', { name: 'Confirm move' }).click();
}

/** `pick` chooses how good each move is: 0 is the best. */
export async function playAll(page: Page, n: number, pick: (decision: Decision, i: number) => number): Promise<void> {
  for (const [i, decision] of challenge(n).decisions.entries()) {
    await playMove(page, decision, decision.outcomes[pick(decision, i)]!.position);
    await page.getByRole('button', { name: /^(Carry on|Continue from the best move|See your result)$/ }).click();
  }
}
