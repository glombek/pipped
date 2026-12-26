import { expect, test, type Page } from '@playwright/test';
import type { Decision } from '../../src/challenges/challenge.ts';
import { LAUNCH_NOON, playMove, round } from '../play.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const summary = (page: Page) => page.locator('.board > .sr-only');

/** `pick` chooses how good each move is: 0 is the best. */
async function playRound(page: Page, n: number, pick: (decision: Decision, i: number) => number = () => 0, from = 0): Promise<void> {
  const { decisions } = round(n);
  for (const [i, decision] of decisions.entries()) {
    if (i < from) continue;
    await expect(page.getByText(`Decision ${i + 1} of 5`)).toBeVisible();
    await playMove(page, decision, decision.outcomes[pick(decision, i)]!.position);
    await button(page, i === decisions.length - 1 ? 'See your result' : /^(Carry on|Continue from the best move)$/).click();
  }
}

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /policy|refused to/i.test(m.text()) && problems.push(m.text()));
  (page as any).problems = problems;
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
});
test.afterEach(({ page }) => expect((page as any).problems).toEqual([]));

test('Bear off: a perfect round, then the next one @base', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('bear-off');
  await expect(page).toHaveTitle('Bear off (trial) | Pipped: daily backgammon');
  await expect(page.getByText('Clear your checkers. Don’t get hit.')).toBeVisible();
  await expect(page.getByText('This is a trial of a new game.')).toBeVisible();
  await button(page, 'Play round 1').click();
  await expect(page.getByText(/^You: \d+ checkers left$/)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('pips');
  await playRound(page, 1);
  await expect(heading(page, '100 out of 100')).toBeVisible();
  await expect(page.getByText('No mistakes')).toBeVisible();
  await expect(page.locator('.rows .row')).toHaveCount(5);
  await button(page, 'Next round').click();
  await expect(button(page, 'Play round 2')).toBeVisible();
  // With no round in the address, it's the first one not finished.
  await page.goto('bear-off');
  await expect(button(page, 'Play round 2')).toBeVisible();
});

test('Bear off: a bad move is explained, but only afterwards @base', async ({ page }) => {
  await page.goto('bear-off?c=1');
  await button(page, 'Play round 1').click();
  const { decisions: [first] } = round(1);
  await expect(summary(page)).toContainText('Red can still hit from the bar.');
  await expect(page.locator('body')).not.toContainText(/in 36|chance|safe|risk/i);
  const worst = first!.outcomes.at(-1)!;
  await playMove(page, first!, worst.position);
  await expect(heading(page, 'Big blunder')).toBeVisible();
  const drop = ((first!.outcomes[0]!.win - worst.win) / 10).toFixed(1);
  await expect(page.getByText(`Win chance drops ${drop} points`)).toBeVisible();
  for (const { risk } of [worst, first!.outcomes[0]!]) {
    await expect(page.locator('.risks')).toContainText(`${risk!.off} off, ${risk!.shots} in 36 chance of being hit`);
  }
  const rolls = page.getByRole('img', { name: new RegExp(`^${worst.risk!.shots} of Red’s 36 rolls hit:`) });
  await expect(rolls).toBeHidden();
  await button(page, 'Show the rolls that hit').click();
  await expect(rolls).toBeVisible();
  await button(page, 'Continue from the best move').click();
  await expect(page.getByText('Decision 2 of 5')).toBeVisible();
  await expect(page.getByText(/^Computer (couldn’t move|played .+)\. You rolled/)).toBeVisible();
});

test('Bear off: a move that looks as safe gets a reason @base', async ({ page }) => {
  const { decisions: [first] } = round(2);
  await page.goto('bear-off?c=2');
  await button(page, 'Play round 2').click();
  await playMove(page, first!, first!.outcomes[1]!.position);
  await expect(page.getByText(/^If Red stays put, \d+ of your next 36 rolls will force you to leave a checker open\./)).toBeVisible();
  // Red then rolls something that can't come in.
  expect(first!.reply!.steps).toEqual([]);
  await button(page, 'Continue from the best move').click();
  await expect(page.getByText(/^Computer couldn’t move\. You rolled/)).toBeVisible();
});

test('Bear off: reloading part way through, then choosing another round @base', async ({ page }) => {
  await page.goto('bear-off');
  await button(page, 'All rounds').click();
  await expect(page.locator('.row')).toHaveCount(10);
  await button(page, 'Round 4 Play').click();
  await button(page, 'Play round 4').click();
  const [first] = round(4).decisions;
  await playMove(page, first!, first!.outcomes[0]!.position);
  // Closed while the feedback is showing: the answer counts, and it's still round 4.
  await page.reload();
  await button(page, 'Carry on with round 4').click();
  await expect(page.getByText('Decision 2 of 5')).toBeVisible();
  await page.reload();
  await button(page, 'All rounds').click();
  await expect(button(page, 'Round 4 Carry on')).toBeVisible();
  await button(page, 'Round 7 Play').click();
  await expect(button(page, 'Play round 7')).toBeVisible();
  await page.goto('bear-off?c=11');
  await expect(heading(page, 'There’s no round 11')).toBeVisible();
  await page.goto('bear-off?c=nonsense');
  await expect(button(page, 'Carry on with round 4')).toHaveCount(0);
  await expect(button(page, 'Play round 1')).toBeVisible();
});

test('Bear off: sharing, looking back, and the list of rounds @base', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => ((window as any).copied = t) } });
  });
  await page.goto('bear-off?c=3');
  await button(page, 'Play round 3').click();
  await playRound(page, 3, (d, i) => (i === 1 ? d.outcomes.length - 1 : 0));
  await page.getByLabel('Your name, for friends').fill('Joe');
  await button(page, 'Share result').click();
  await expect(page.getByText('Copied. Paste it to a friend.')).toBeVisible();
  const text: string = await page.evaluate(() => (window as any).copied);
  expect(text).toMatch(/^Pipped: Bear off \(trial\) #3\n80\/100\n⚪🛑⚪⚪⚪\nhttp:\/\/localhost:\d+\/(pipped\/)?bear-off\?c=3#1\.0\.[0-9a-z]{10}\.Joe$/u);
  await page.locator('.rows .row').nth(1).click();
  await expect(heading(page, 'Big blunder')).toBeVisible();
  await expect(page.locator('.risks')).toContainText('in 36 chance of being hit');
  await button(page, 'Back to your result').click();
  await button(page, 'All rounds').click();
  await expect(button(page, 'Round 3 Done, 80 out of 100')).toBeVisible();
});

test('Bear off: a friend’s link hides the score until you’ve played, and a hostile one is harmless @base', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('bear-off?c=5#1.0.0000002s00.Priya');
  await expect(page.getByText('Priya has challenged you.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('out of 100');
  await button(page, 'Play round 5').click();
  await playRound(page, 5);
  await expect(heading(page, 'You pipped them!')).toBeVisible();
  await button(page, 'Your full result').click();
  await expect(heading(page, '100 out of 100')).toBeVisible();
  await page.goto('about:blank');
  await page.goto(`bear-off?c=6#1.0.0000000000.${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
  await expect(page.getByText('<img src=x onerror=a')).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
  await page.goto('about:blank');
  await page.goto('bear-off?c=6#%%%');
  await expect(page.getByText('Five decisions, one best move each.')).toBeVisible();
});

test('Bear off: every round works offline after one visit @base', async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.goto('bear-off');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const saved = () => page.evaluate(async () => (await (await caches.open('pipped-challenges-v1')).keys()).filter((r) => r.url.includes('/bear-off-trial/')).length);
  await expect.poll(saved).toBe(11); // And the index.
  await context.setOffline(true);
  await page.goto('bear-off?c=10');
  await button(page, 'Play round 10').click();
  await playRound(page, 10);
  await expect(heading(page, '100 out of 100')).toBeVisible();
  await button(page, 'Next round').click();
  await expect(button(page, 'Play round 1')).toBeVisible();
});

test('Bear off: nothing leads to it, and nobody else pays for it @base', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto('');
  await expect(page.getByRole('link', { name: /On a roll/ })).toBeVisible();
  await expect(page.locator('a[href*="bear-off"]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/bear off/i);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  expect(asked.filter((url) => url.includes('bear-off-trial'))).toEqual([]);
  // Saved for offline with the other pages, but none of its rounds.
  const saved = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) urls.push(r.url);
    return urls.filter((url) => url.includes('bear-off'));
  });
  expect(saved.filter((url) => url.includes('challenges'))).toEqual([]);
  expect(saved.length).toBeLessThanOrEqual(2);
  await page.goto('bear-off');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});

for (const [name, width, height] of [['small', 360, 640], ['tall', 390, 844], ['sideways', 844, 390]] as const) {
  test(`Bear off: fits a ${name} screen @base`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const fits = async (label: string) => {
      const box = (await button(page, label).boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    };
    // The most there is to say: a reason, as well as the rolls.
    for (const [n, which] of [[2, 1], [9, 1]] as const) {
      await page.goto(`bear-off?c=${n}`);
      await fits(`Play round ${n}`);
      await fits('All rounds');
      await button(page, `Play round ${n}`).click();
      await fits('Confirm move');
      const first = round(n).decisions[0]!;
      await playMove(page, first, first.outcomes[which]!.position);
      await expect(page.locator('.why')).toBeVisible();
      await fits('Continue from the best move');
      const board = (await page.locator('.surface').boundingBox())!;
      expect(board.width).toBeGreaterThan(200);
      expect(board.x + board.width).toBeLessThanOrEqual(width);
    }
  });
}
