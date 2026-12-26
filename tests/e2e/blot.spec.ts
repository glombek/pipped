import { expect, test, type Page } from '@playwright/test';
import { LAUNCH_NOON, enterMove, playMove, puzzle } from '../play.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const lose = (page: Page, n: number, which: number) => playMove(page, puzzle(n), puzzle(n).outcomes.at(-which)!.position);
const win = (page: Page, n: number) => playMove(page, puzzle(n), puzzle(n).outcomes[0]!.position);

test.beforeEach(({ page }) => page.clock.install({ time: new Date(LAUNCH_NOON) }));

test('from the list of games to a first-try win and back @base', async ({ page }) => {
  await page.goto('');
  await page.getByRole('link', { name: /Blot.*Play/ }).click();
  await expect(page).toHaveTitle('Blot | Pipped: daily backgammon');
  await expect(page.getByText('Everyone gets the same one today.')).toBeVisible();
  await button(page, 'Play puzzle #1').click();
  await win(page, 1);
  await expect(heading(page, 'Spot on!')).toBeVisible();
  await page.getByRole('link', { name: 'Pipped daily backgammon' }).click();
  await expect(page.getByRole('link', { name: /Blot.*Spot on!/ })).toBeVisible();
  await page.getByRole('link', { name: /On a roll.*Play/ }).click();
  await expect(button(page, 'Play challenge #1')).toBeVisible();
});

test('a new puzzle each day', async ({ page }) => {
  await page.goto('blot?c=3');
  await expect(heading(page, 'Not open yet')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00'));
  await page.goto('blot');
  await expect(button(page, 'Play puzzle #3')).toBeVisible();
  await button(page, 'All puzzles').click();
  await expect(page.locator('.row')).toHaveCount(3);
});

test('wrong tries, a repeat, a reload and then the answer', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => ((window as any).copied = t) } });
  });
  await page.goto('blot?c=1');
  await button(page, 'Play puzzle #1').click();
  const summary = page.locator('.board > .sr-only');
  const before = await summary.textContent();
  await lose(page, 1, 1);
  await expect(page.getByText('Two tries left.')).toBeVisible();
  await button(page, 'Try again').click();
  await expect(page.getByText('Try 2 of 3')).toBeVisible();
  await expect(summary).toHaveText(before!);
  // The same move again doesn't cost a try.
  await enterMove(page, puzzle(1), puzzle(1).outcomes.at(-1)!.position);
  await expect(page.getByText('You’ve tried that one.')).toBeVisible();
  await expect(button(page, 'Confirm move')).toBeDisabled();
  await page.reload();
  await button(page, 'Carry on with puzzle #1').click();
  await expect(page.getByText('Try 2 of 3')).toBeVisible();
  await win(page, 1);
  await expect(heading(page, 'Got it in 2')).toBeVisible();
  await expect(page.locator('.rows .row')).toHaveCount(2);
  await button(page, 'Share result').click();
  await expect(page.getByText('Copied. Paste it to a friend.')).toBeVisible();
  expect(await page.evaluate(() => (window as any).copied)).toMatch(/^Pipped: Blot #1\nGot it in 2\n🛑⚪\nhttp:\/\/localhost:\d+\/blot\?c=1#1\.1\.\w{4}\.$/u);
});

test('running out of tries shows the answer', async ({ page }) => {
  await page.goto('blot?c=2');
  await button(page, 'Play puzzle #2').click();
  for (const which of [1, 2]) {
    await lose(page, 2, which);
    await button(page, 'Try again').click();
  }
  await lose(page, 2, 3);
  await expect(heading(page, 'Blotted it!')).toBeVisible();
  await expect(page.locator('.row.answer')).toContainText('Best');
});

test('a friend’s link hides their result until you’ve played', async ({ page }) => {
  await page.goto('blot?c=2#1.1.5k2i00.Priya');
  await expect(page.getByText('Priya has challenged you')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Got it');
  await button(page, 'Play puzzle #2').click();
  await win(page, 2);
  await expect(heading(page, 'You pipped them!')).toBeVisible();
  await expect(page.getByText(/You needed two tries fewer than Priya on Blot\s#2\./)).toBeVisible();
  await button(page, 'Your full result').click();
  await expect(heading(page, 'Spot on!')).toBeVisible();
});

test('works offline after one visit', async ({ page, context }) => {
  // Opening the list of games is enough to save them all.
  await page.goto('');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('pipped-challenges-v1')).keys()).filter((r) => r.url.endsWith('/2.json')).length)).toBe(3);
  await context.setOffline(true);
  await page.goto('');
  await page.getByRole('link', { name: /Blot/ }).click();
  await button(page, 'Play puzzle #1').click();
  await win(page, 1);
  await expect(heading(page, 'Spot on!')).toBeVisible();
});

for (const [name, width, height] of [['small', 360, 640], ['sideways', 740, 360]] as const) {
  test(`fits a ${name} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('blot');
    await button(page, 'Play puzzle #1').click();
    const fits = async (label: string) => {
      const box = (await button(page, label).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    };
    await fits('Confirm move');
    await lose(page, 1, 1);
    await fits('Try again');
  });
}
