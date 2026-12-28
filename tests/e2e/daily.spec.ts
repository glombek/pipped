import { expect, test, type Page } from '@playwright/test';
import { endpoints } from '../../src/ui/board.ts';
import { LAUNCH_NOON, challenge, playAll, playMove } from '../play.ts';

const at = (page: Page, time = LAUNCH_NOON) => page.clock.install({ time: new Date(time) });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const RESULT = '1.1.000000000c00002a.Priya';

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /policy|refused to/i.test(m.text()) && problems.push(m.text()));
  (page as any).problems = problems;
});
test.afterEach(({ page }) => expect((page as any).problems).toEqual([]));

test('a perfect round, start to finish @base', async ({ page }) => {
  test.setTimeout(60_000);
  await at(page);
  await page.goto('on-a-roll');
  await expect(page).toHaveTitle('On a roll | Pipped: daily backgammon');
  await button(page, 'Play challenge #1').click();
  await playAll(page, 1, () => 0);
  await expect(heading(page, 'You’re on a roll!')).toBeVisible();
  await button(page, 'Review your moves').click();
  await expect(heading(page, '100 out of 100')).toBeVisible();
  await expect(page.locator('.rows .row')).toHaveCount(8);
});

test('mistakes, then sharing, then looking back', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => ((window as any).copied = t) } });
  });
  await at(page);
  await page.goto('on-a-roll');
  await button(page, 'Play challenge #1').click();
  await playAll(page, 1, (d, i) => (i === 0 ? d.outcomes.length - 1 : 0));
  await page.getByLabel('Your name, for friends').fill('Joe');
  await button(page, 'Share result').click();
  await expect(page.getByText('Copied. Paste it to a friend.')).toBeVisible();
  const text: string = await page.evaluate(() => (window as any).copied);
  expect(text).toMatch(/^Pipped: On a roll #1\n\d+\/100\n🛑⚪{7}\nhttp:\/\/localhost:\d+\/on-a-roll\?c=1#1\.1\.[0-9a-z]{16}\.Joe$/u);
  await page.locator('.rows .row').first().click();
  await expect(heading(page, 'Big blunder')).toBeVisible();
  await expect(page.getByText(/^Ranked \d+(st|nd|rd|th) of \d+ moves$/)).toBeVisible();
  await expect(button(page, 'Best move')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Next').click();
  await expect(heading(page, 'Best')).toBeVisible();
});

test('the computer’s move stays marked until the next tap', async ({ page }) => {
  await at(page);
  await page.goto('on-a-roll');
  await button(page, 'Play challenge #1').click();
  const [first] = challenge(1).decisions;
  await playMove(page, first!, first!.outcomes[0]!.position);
  const { trails } = endpoints(first!.reply!.steps);
  expect(trails.map(({ dice }) => dice)).toEqual([2]);
  await button(page, 'Carry on').click();
  // Yellow for the first die, then pink as the same checker goes on.
  for (const color of ['#ffd84d', '#ff9ff3']) {
    await page.waitForFunction((c) => ['.left', '.checker .landed'].every((end) => document.querySelector(`.surface ${end}`)?.getAttribute('stroke') === c), color);
  }
  await expect(page.getByText(/^Computer played /)).toBeVisible();
  for (const end of ['left', 'landed']) await expect(page.locator(`.surface .${end}`)).toHaveCount(trails.length);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/last-daily.png` });
  await page.locator('.place:enabled').first().click();
  await expect(page.locator('.surface .landed')).toHaveCount(0);
});

test('undo, and closing the app part way through', async ({ page }) => {
  await at(page);
  await page.goto('on-a-roll');
  await button(page, 'Play challenge #1').click();
  const [first, second] = challenge(1).decisions;
  const summary = page.locator('.board > .sr-only');
  const before = await summary.textContent();
  await page.locator('.place:enabled').first().click();
  await page.locator('.place[aria-label$="Move here"]').first().click();
  await expect(button(page, 'Undo')).toBeEnabled();
  expect(await summary.textContent()).not.toBe(before);
  await button(page, 'Undo').click();
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(summary).toHaveText(before!);
  await playMove(page, first!, first!.outcomes[1]!.position);
  // Closed while the feedback is showing: the answer counts, and the next decision is waiting.
  await page.reload();
  await button(page, 'Carry on with challenge #1').click();
  await expect(page.getByText('Decision 2 of 8')).toBeVisible();
  await playMove(page, second!, second!.outcomes[0]!.position);
  await expect(heading(page, 'Best move')).toBeVisible();
});

test('a friend’s link hides the score until you have played @base', async ({ page }) => {
  test.setTimeout(60_000);
  await at(page);
  await page.goto(`on-a-roll?c=1#${RESULT}`);
  await expect(page.getByText('Priya has challenged you')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('97');
  await button(page, 'Play challenge #1').click();
  await playAll(page, 1, (d, i) => (i < 2 ? d.outcomes.length - 1 : 0));
  await expect(heading(page, 'You’ve been pipped!')).toBeVisible();
  await expect(page.getByText(/^Priya beat you by \d+ points at On a roll\s#1\.$/)).toBeVisible();
  // Opened again later, it goes straight to the comparison.
  await page.reload();
  await expect(heading(page, 'You’ve been pipped!')).toBeVisible();
});

test('hostile and broken links are harmless', async ({ page }) => {
  await at(page);
  await page.goto(`on-a-roll?c=1#1.1.0000000000000000.${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
  await expect(page.getByText('<img src=x onerror=a')).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
  await page.goto('about:blank');
  await page.goto('on-a-roll?c=1#%%%');
  await expect(page.getByText('Everyone gets the same positions')).toBeVisible();
  await page.goto('about:blank');
  await page.goto('on-a-roll?c=3');
  await expect(heading(page, 'Not open yet')).toBeVisible();
  await page.goto('about:blank');
  await page.goto('on-a-roll?c=nonsense');
  await expect(button(page, 'Play challenge #1')).toBeVisible();
});

test('each day has its own challenge, and midnight does not interrupt one', async ({ page }) => {
  await at(page, '2026-12-25T23:59:30');
  await page.goto('on-a-roll');
  await button(page, 'Play challenge #2').click();
  await page.clock.fastForward('02:00');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Decision 1 of 8')).toBeVisible();
  const first = challenge(2).decisions[0]!;
  await playMove(page, first, first.outcomes[0]!.position);
  await page.reload();
  await expect(button(page, 'Play challenge #3')).toBeVisible();
  await button(page, 'All challenges').click();
  await expect(page.locator('.row')).toHaveCount(3);
  await page.locator('.row', { hasText: '#2' }).click();
  await expect(button(page, 'Carry on with challenge #2')).toBeVisible();
});

test('running out of challenges is explained', async ({ page }) => {
  await at(page, '2030-01-01T12:00:00');
  await page.goto('on-a-roll');
  await expect(heading(page, 'No new challenge yet')).toBeVisible();
  await button(page, 'All challenges').click();
  await expect(button(page, /#1 /).last()).toBeVisible();
});

test('works from the keyboard', async ({ page }) => {
  await at(page);
  await page.goto('on-a-roll');
  await button(page, 'Play challenge #1').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Decision 1 of 8')).toBeVisible();
  await page.locator('.place:enabled').first().focus();
  await page.keyboard.press('Enter');
  // Focus moves to a place the checker can go, so Enter plays it.
  await expect(page.locator('.place:focus')).toHaveAttribute('aria-label', /Move here$/);
  await page.keyboard.press('Enter');
  await expect(button(page, 'Undo')).toBeEnabled();
});

for (const [name, width, height] of [['tiny', 360, 560], ['small', 360, 640], ['tall', 390, 844], ['sideways', 740, 360], ['desktop', 1280, 800]] as const) {
  test(`fits a ${name} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await at(page);
    await page.goto('on-a-roll');
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await button(page, 'Play challenge #1').click();
    expect(await sideways()).toBeLessThanOrEqual(0);
    const board = (await page.locator('.surface').boundingBox())!;
    expect(board.width).toBeGreaterThan(200);
    // The move can be made and confirmed without scrolling.
    if (height >= 600 || width > height) {
      const confirm = (await button(page, 'Confirm move').boundingBox())!;
      expect(confirm.y + confirm.height).toBeLessThanOrEqual(height);
    }
    const first = challenge(1).decisions[0]!;
    await playMove(page, first, first.outcomes.at(-1)!.position);
    await expect(button(page, 'Continue from the best move')).toBeVisible();
    if (height >= 600 || width > height) {
      const next = (await button(page, 'Continue from the best move').boundingBox())!;
      expect(next.y + next.height).toBeLessThanOrEqual(height);
    }
    expect(await sideways()).toBeLessThanOrEqual(0);
  });
}
