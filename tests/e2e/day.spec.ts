import { expect, test, type Page } from '@playwright/test';
import { encodeDay } from '../../src/game/today.ts';
import { LAUNCH_NOON, playMove, puzzle } from '../play.ts';

const PERFECT = [0, 0, 0, 0, 0, 0, 0, 0];
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const link = (page: Page, name: string | RegExp) => page.getByRole('link', { name });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const PRIYA = encodeDay({ results: [[300, ...PERFECT.slice(1)], [300, 0], [0, 0, 0, 0, 0], [1, 2, 40]], name: 'Priya' });

/** Saves finished games, without writing over anything played since. */
const finish = (page: Page, games: { roll?: boolean; blot?: boolean; bear?: boolean; dice?: boolean }, number = 1) =>
  page.addInitScript(({ games, number, PERFECT, solved }) => {
    const save = (type: string, value: object) => localStorage.getItem(`pipped:${type}:${number}`) ?? localStorage.setItem(`pipped:${type}:${number}`, JSON.stringify(value));
    const answers = (type: string, losses: number[], choice = 'x') =>
      save(type, { schema: 1, type, number, scoring: 1, startedOn: '2026-12-24', choices: losses.map(() => choice), losses, rolls: losses.map(() => [6, 5]) });
    if (games.roll) answers('on-a-roll', PERFECT);
    if (games.blot) answers('blot', [0], solved);
    if (games.bear) answers('bear-off', [0, 0, 0, 0, 200]);
    if (games.dice) save('preloaded-dice', { schema: 1, level: 'medium', startedOn: '2026-12-24', rolls: [[6, 5]], ends: ['.'.repeat(24) + 'A.'] });
  }, { games, number, PERFECT, solved: puzzle(number).outcomes[0]!.position });

const copying = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => ((window as any).copied = t) } });
  });
const copied = (page: Page): Promise<string> => page.evaluate(() => (window as any).copied);

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  (page as any).problems = problems;
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
});
test.afterEach(({ page }) => expect((page as any).problems).toEqual([]));

test('finishing a game leads to the next one that isn’t finished @base', async ({ page }) => {
  await finish(page, { bear: true });
  await page.goto('bear-off');
  await link(page, 'Next: On a roll').click();
  await expect(button(page, 'Play challenge #1')).toBeVisible();
  await finish(page, { roll: true });
  await page.goto('blot');
  await button(page, 'Play puzzle #1').click();
  await playMove(page, puzzle(1), puzzle(1).outcomes[0]!.position);
  await expect(button(page, /Share all/)).toHaveCount(0);
  // On a roll and Bear off are done, so only the full game is left.
  await link(page, 'Next: Preloaded dice').click();
  await expect(button(page, 'Play game #1')).toBeVisible();
});

test('an earlier day leads through that day’s games', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00'));
  await finish(page, { roll: true }, 2);
  await page.goto('on-a-roll?c=2');
  await link(page, 'Next: Blot #2').click();
  await expect(button(page, 'Play puzzle #2')).toBeVisible();
});

test('with all four finished, one button shares them all @base', async ({ page }) => {
  await copying(page);
  await finish(page, { roll: true, blot: true, bear: true });
  await page.goto('');
  await expect(link(page, /On a roll.*100/)).toBeVisible();
  await expect(button(page, /Share all/)).toHaveCount(0);
  await finish(page, { dice: true });
  for (const at of ['', 'on-a-roll', 'blot', 'bear-off', 'preloaded-dice']) {
    await page.goto(at);
    await button(page, 'Share all 4 daily games').click();
    await expect(page.getByText('Copied. Paste it to a friend.')).toBeVisible();
    expect(await copied(page)).toMatch(/^Pipped: daily games #1\nOn a roll: 100\/100 I’m on a roll!\n⚪{8}\nBlot: Spot on! Got it in 1\n⚪\nBear off: 87\/100\n⚪{4}🔴\nPreloaded dice: Won by 1 pip\n⚪\nhttp:.*\/daily\?c=1#\S+$/u);
  }
  // Sent to themselves, it's a draw.
  const words = await copied(page);
  await page.goto(words.split('\n').at(-1)!);
  await expect(heading(page, 'Neck and neck')).toBeVisible();
});

test('a friend’s challenge to all four, from the link to the result @base', async ({ page }) => {
  await copying(page);
  await finish(page, { bear: true });
  await page.goto(`daily?c=1#${PRIYA}`);
  await expect(heading(page, 'Priya has challenged you!')).toBeVisible();
  // Only what's been played is given away.
  await expect(link(page, 'Bear off You: 87/100 Priya: 100/100 Lost')).toBeVisible();
  await expect(link(page, 'Blot Play')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Got it in');
  await expect(page.locator('main')).not.toContainText('a gammon');
  await finish(page, { roll: true });
  await page.reload();
  await link(page, 'Next: Blot').click();
  await expect(page.getByText('Priya has challenged you.')).toBeVisible();
  await button(page, 'Play puzzle #1').click();
  await playMove(page, puzzle(1), puzzle(1).outcomes[0]!.position);
  await expect(heading(page, 'You pipped them!')).toBeVisible();
  await link(page, 'Next: Preloaded dice').click();
  await expect(page.getByText('Priya has challenged you to a game')).toBeVisible();
  await finish(page, { dice: true });
  await page.reload();
  await expect(heading(page, 'You’ve been pipped!')).toBeVisible();
  await link(page, 'All 4 games against Priya').click();
  await expect(heading(page, 'Neck and neck')).toBeVisible();
  await expect(page.getByText('You and Priya won two games each.')).toBeVisible();
  await expect(link(page, 'Preloaded dice You: Won by 1 pip Priya: Won a gammon by 40 pips Lost')).toBeVisible();
  await page.getByLabel('Your name, for friends').fill('Sam');
  await button(page, 'Send yours back').click();
  expect(await copied(page)).toMatch(/-Sam$/);
});

test('hostile, broken and early links are harmless', async ({ page }) => {
  await page.goto(`daily?c=1#${encodeDay({ results: [PERFECT, [0], [0, 0, 0, 0, 0], [1, 1, 5]], name: '<img src=x onerror=alert(1)>' })}`);
  await expect(heading(page, '<img src=x onerror=a has challenged you!')).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
  await page.goto('about:blank');
  await page.goto('daily?c=9#nonsense');
  await expect(heading(page, 'Not open yet')).toBeVisible();
  await page.goto('about:blank');
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00'));
  await page.goto('daily#nonsense');
  await expect(heading(page, 'Today’s games')).toBeVisible();
  await expect(link(page, 'Start with: On a roll')).toBeVisible();
});

test('a day’s challenge opens offline after one visit @base', async ({ page, context }) => {
  await page.goto('');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.goto(`daily?c=1#${PRIYA}`);
  await expect(heading(page, 'Priya has challenged you!')).toBeVisible();
});

for (const [width, height] of [[390, 844], [390, 664], [375, 667], [360, 640], [844, 390], [667, 375]] as const) {
  test(`sharing all four fits at ${width}x${height}`, async ({ page }) => {
    await finish(page, { roll: true, blot: true, bear: true, dice: true });
    await page.setViewportSize({ width, height });
    await page.goto('');
    const share = (await button(page, 'Share all 4 daily games').boundingBox())!;
    expect(share.y + share.height).toBeLessThanOrEqual(height);
    for (const at of [`daily?c=1#${PRIYA}`, 'on-a-roll', 'blot', 'bear-off', 'preloaded-dice']) {
      await page.goto(at);
      await expect(page.locator('main h1')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), at).toBeLessThanOrEqual(0);
    }
  });
}
