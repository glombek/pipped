import { spawn } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { LAUNCH_NOON, challenge, playAll, playMove } from '../play.ts';

const ready = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
const saved = (page: Page) =>
  page.evaluate(async () => (await (await caches.open('pipped-challenges-v1')).keys()).map((r) => new URL(r.url).pathname.split('/').pop()));

test('plays offline after one visit, from any link @base', async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
  await page.goto('on-a-roll');
  await ready(page);
  await expect.poll(() => saved(page)).toContain('5.json');
  await context.setOffline(true);
  await page.goto('on-a-roll?c=1#1.1.000000000c00002a.Priya');
  await page.getByRole('button', { name: 'Play challenge #1' }).click();
  await playAll(page, 1, () => 0);
  await expect(page.getByRole('heading', { name: 'You pipped them!' })).toBeVisible();
});

test('says so when a challenge is not saved', async ({ page, context }) => {
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
  await page.goto('on-a-roll');
  await ready(page);
  await expect.poll(() => saved(page)).toContain('5.json');
  await page.evaluate(async () => {
    const cache = await caches.open('pipped-challenges-v1');
    for (const key of await cache.keys()) if (key.url.endsWith('/1.json')) await cache.delete(key);
  });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Play challenge #1' }).click();
  await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Decision 1 of 8')).toBeVisible();
});

test('a new version waits for the end of a round', async ({ page }) => {
  // Its own copy of the site, which can be updated without touching other tests.
  const site = await mkdtemp(join(tmpdir(), 'pipped-'));
  await cp('dist', site, { recursive: true });
  const server = spawn('node', ['scripts/serve.ts'], { env: { ...process.env, PORT: '0', DIST: site }, stdio: 'pipe' });
  const address = await new Promise<string>((up) => server.stdout.once('data', (said) => up(String(said).trim())));
  try {
    await updates(page, `${address}on-a-roll`, join(site, 'sw.js'));
  } finally {
    server.kill();
    await rm(site, { recursive: true });
  }
});

async function updates(page: Page, address: string, worker: string): Promise<void> {
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
  await page.goto(address);
  await ready(page);
  await page.reload();
  await page.getByRole('button', { name: 'Play challenge #1' }).click();
  await expect(page.getByText('Decision 1 of 8')).toBeVisible();

  await writeFile(worker, (await readFile(worker, 'utf8')).replace(/pipped-app-\w+/, 'pipped-app-newer'));
  await page.evaluate(async () => {
    const registration = (await navigator.serviceWorker.getRegistration())!;
    await registration.update();
  });
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())!.waiting)).toBe(true);
  const offer = page.getByText('A new version is ready');
  await expect(offer).toHaveCount(0);
  const first = challenge(1).decisions[0]!;
  await playMove(page, first, first.outcomes[0]!.position);
  await expect(offer).toHaveCount(0);

  await page.reload();
  await expect(offer).toBeVisible();
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Carry on with challenge #1' })).toBeVisible();
  // The old app is gone; the saved challenges are not.
  const kept = await page.evaluate(() => caches.keys());
  expect(kept.sort()).toEqual(['pipped-app-newer', 'pipped-challenges-v1']);
}
