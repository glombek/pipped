import { expect, test, type Page } from '@playwright/test';
import { BEAR_OFF, BLOT, ON_A_ROLL } from '../../src/challenges/games.ts';
import { LAUNCH_NOON } from '../play.ts';

const MINI = ['On a roll', 'Blot', 'Bear off'];
const FULL = ['Preloaded dice', 'Free play'];

/** Results of today's mini games, with the longest words each can show. */
const played = (page: Page) =>
  page.addInitScript((saved) => {
    for (const [key, value] of saved) localStorage.setItem(key!, value!);
  }, [
    [ON_A_ROLL, [0, 0, 0, 0, 0, 0, 0, 0]] as const,
    [BLOT, [300, 300, 300]] as const,
    [BEAR_OFF, [0, 200]] as const,
  ].map(([game, losses]) => [
    `pipped:${game.type}:1`,
    JSON.stringify({ schema: 1, type: game.type, number: 1, scoring: game.scoring.lines.version, startedOn: '2026-12-24', choices: losses.map(() => 'x'), losses, rolls: losses.map(() => [6, 5]) }),
  ]));

test.beforeEach(({ page }) => page.clock.install({ time: new Date(LAUNCH_NOON) }));

test('mini games and full games are separate groups @base', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Mini games', 'Full games']);
  for (const [title, names] of [['Mini games', MINI], ['Full games', FULL]] as const) {
    const group = page.getByRole('region', { name: title });
    await expect(group.getByRole('link')).toHaveCount(names.length);
    await expect(group.locator('a .about strong')).toHaveText([...names]);
  }
});

test('each game says what it is and how today went @base', async ({ page }) => {
  await played(page);
  await page.goto('');
  await expect(page.getByRole('link', { name: 'On a roll Eight decisions, one best move each. Finished 100/100' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Blot One position. Three tries to find the best move. Finished Blotted it!' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bear off Clear your checkers. Don’t get hit. Daily Carry on' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Preloaded dice .+ Daily Play$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Free play .+ Play$/ })).toBeVisible();
  // Finished ones have a green tick in place of the word.
  for (const [type, colour] of [['on-a-roll', 'rgb(111, 220, 140)'], ['blot', 'rgb(111, 220, 140)'], ['bear-off', 'rgb(255, 216, 77)'], ['preloaded-dice', 'rgb(255, 216, 77)']]) {
    await expect(page.locator(`[data-game=${type}] .daily`)).toHaveCSS('background-color', colour!);
  }
  await expect(page.locator('.daily svg')).toHaveCount(2);
  await expect(page.getByRole('link', { name: /^Free play/ })).not.toContainText('Daily');
});

// The safe areas of an installed app, then Safari with its bars showing, small phones, and sideways.
for (const [width, height, top, bottom] of [[393, 852, 59, 34], [390, 844, 0, 0], [390, 664, 0, 0], [375, 667, 0, 0], [360, 640, 0, 0], [844, 390, 0, 0], [667, 375, 0, 0]] as const) {
  for (const some of [false, true]) {
    test(`all five games fit ${width}x${height}${top ? ' with safe areas' : ''}, ${some ? 'some' : 'none'} played`, async ({ page }) => {
      if (some) await played(page);
      await page.setViewportSize({ width, height });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: 0, right: 0 } });
      await page.goto('');
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (some) await expect(page.getByRole('link', { name: /Bear off.*Carry on/ })).toBeVisible();
      for (const name of [...MINI, ...FULL]) {
        const link = page.getByRole('link', { name: new RegExp(`^${name} `) });
        const box = (await link.boundingBox())!;
        expect(box.y, name).toBeGreaterThanOrEqual(top);
        expect(box.y + box.height, name).toBeLessThanOrEqual(height - bottom);
        expect(box.x, name).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, name).toBeLessThanOrEqual(width);
        expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
        // The Daily tab, or its tick, covers neither the name nor how today went.
        if (name !== 'Free play') {
          const daily = (await link.locator('.daily').boundingBox())!;
          for (const other of ['strong', '.status']) {
            const words = (await link.locator(other).boundingBox())!;
            expect(daily.y + daily.height <= words.y || daily.x >= words.x + words.width, `${name} ${other}`).toBe(true);
          }
        }
        // The name is on one line, and nothing is cut off.
        const title = link.locator('strong');
        expect(await title.evaluate((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), name).toBeLessThan(1.5);
        expect(await title.evaluate((e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          return range.getBoundingClientRect().width - e.parentElement!.getBoundingClientRect().width;
        }), name).toBeLessThanOrEqual(0);
      }
      const sizes = await page.locator('main :is(strong, span, p, h2)').evaluateAll((all) => all.map((e) => parseFloat(getComputedStyle(e).fontSize)));
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(14);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test('very large text wraps instead of being cut off', async ({ page }) => {
  await played(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('');
  await page.addStyleTag({ content: 'body, .games :is(strong, span) { font-size: 34px !important; }' });
  await expect(page.getByRole('link', { name: /Bear off.*Carry on/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const cut = await page.locator('.games a').evaluateAll((links) => links.filter((a) => a.scrollWidth > a.clientWidth + 1 || a.scrollHeight > a.clientHeight + 1).length);
  expect(cut).toBe(0);
});
