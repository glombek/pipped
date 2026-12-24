import { expect, test, type Page } from '@playwright/test';
import { decode, encode, flip, off } from '../../src/core/position.ts';
import { Turn, findPlay } from '../../src/core/rules.ts';
import { START, outcome, position, sideAt, type Match } from '../../src/game/match.ts';
import { LAUNCH_NOON } from '../play.ts';

const KEY = 'pipped:two-players:current';
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const turn = (page: Page, who: 'White' | 'Red') => expect(page.getByRole('heading', { name: `${who}’s turn` })).toBeVisible();
const saved = (page: Page): Promise<Match> => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), KEY);

/** The place on the page for a point counted from a side. The board doesn't turn, so Red's are the other way round. */
const place = (page: Page, side: 1 | -1, at: number) => page.locator(`[data-place="${side === 1 || at === 25 ? at : 25 - at}"]`);

/** Moves and confirms by tapping, for whoever's turn it is. `end` is from their own side. */
async function enter(page: Page, end?: string): Promise<void> {
  const match = await saved(page);
  const side = sideAt(match, match.ends.length);
  const at = side === 1 ? position(match) : flip(position(match));
  const dice = match.rolls.at(-1)!;
  const steps = findPlay(at, dice, decode(end ?? [...new Turn(at, dice).results().keys()][0]!))!;
  if (!steps.length) return button(page, 'Carry on').click();
  for (const { from, to } of steps) {
    const source = place(page, side, from);
    await source.and(page.locator(':enabled')).waitFor();
    if (!/Selected$/.test((await source.getAttribute('aria-label')) ?? '')) await source.click();
    await (to === 0 ? page.locator('[data-place="off"]') : place(page, side, to)).click();
  }
  await button(page, 'Confirm move').click();
}

/** Opens a game part way through. One turn is finished. */
async function open(page: Page, at: string, next: 'White' | 'Red', roll: [number, number] | undefined, seats = 'side'): Promise<void> {
  const rolls = [next === 'Red' ? [6, 1] : [1, 6], ...(roll ? [roll] : [])];
  await page.goto('two-players');
  await page.evaluate(([k, m, s]) => {
    localStorage.setItem(k!, m!);
    localStorage.setItem('pipped:two-players:seats', s!);
  }, [KEY, JSON.stringify({ schema: 1, startedOn: '2026-12-24', rolls, ends: [at] }), seats]);
  await page.reload();
  await button(page, 'Carry on with your game').click();
  await turn(page, next);
}

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /policy|refused to/i.test(m.text()) && problems.push(m.text()));
  (page as any).problems = problems;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
});
test.afterEach(({ page }) => expect((page as any).problems).toEqual([]));

for (const seats of ['Side by side', 'Opposite']) {
  test(`a whole game, ${seats.toLowerCase()}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('');
    await page.getByRole('link', { name: /Two players.*Play/ }).click();
    await button(page, seats).click();
    await button(page, 'Play').click();
    await expect(page.getByRole('heading', { name: 'Who starts?' })).toBeVisible();
    // Nobody has rolled yet.
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
    await button(page, 'Roll').click();
    await expect(page.getByText(/^White rolled \d and Red \d, so (White|Red) starts\.$/)).toBeVisible();
    for (let i = 0; ; i++) {
      const match = await saved(page);
      if (outcome(position(match))) break;
      if (match.rolls.length === match.ends.length) {
        await button(page, 'Roll').click();
        await expect.poll(async () => (await saved(page)).rolls.length).toBe(match.rolls.length + 1);
        continue;
      }
      await turn(page, sideAt(match, match.ends.length) === 1 ? 'White' : 'Red');
      // Prefers running home, so the game ends.
      const side = sideAt(match, match.ends.length);
      const at = side === 1 ? position(match) : flip(position(match));
      const far = (text: string) => decode(text).reduce((sum, n, p) => sum + (n > 0 ? n * (p > 6 ? p * p : p) : 0), 0);
      await enter(page, [...new Turn(at, match.rolls.at(-1)!).results().keys()].sort((a, b) => far(a) - far(b))[0]);
      await expect.poll(async () => (await saved(page)).ends.length).toBe(match.ends.length + 1);
    }
    const winner = outcome(position(await saved(page)))!.winner === 1 ? 'White' : 'Red';
    await expect(page.getByRole('heading', { name: new RegExp(`^${winner} won.*!$`) })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Red' })).toBeVisible();
    await page.getByText('Every roll and move').click();
    await expect(page.locator('.record li').first()).toHaveText(/^(White|Red) \d-\d: /);
    expect((await page.locator('body').innerText()).replace('Change how you sit', '')).not.toMatch(/computer|\byou/i);
    await button(page, 'Play again').click();
    await expect(page.getByRole('heading', { name: 'Who starts?' })).toBeVisible();
  });
}

test('Red hits, takes it back, and counts from their own side', async ({ page }) => {
  // A lone white checker on Red's 20 point.
  await open(page, '.B...ad.c...Ee...C.E....b.', 'Red', [3, 1]);
  await expect(page.getByText('Red rolled 3-1.')).toBeVisible();
  await expect(place(page, -1, 24)).toHaveAccessibleName('Point 24, 2 red. Select');
  await expect(place(page, -1, 1)).toHaveAccessibleName('Point 1, 2 white');
  await expect(page.locator('.surface text').first()).toHaveText('24');
  await place(page, -1, 24).click();
  await place(page, -1, 20).click();
  await expect(page.getByText('24/20*. Confirm when you’re happy.')).toBeVisible();
  await expect(page.locator('.board .sr-only')).toContainText('White has 1 on the bar');
  await button(page, 'Undo').click();
  await button(page, 'Undo').click();
  await expect(page.getByText('Red rolled 3-1.')).toBeVisible();
  await expect(button(page, 'Undo')).toBeDisabled();
  await place(page, -1, 24).click();
  await place(page, -1, 20).click();
  await button(page, 'Confirm move').click();
  await turn(page, 'White');
  await expect(page.getByText('Roll when you’re ready, White.')).toBeVisible();
  const { ends } = await saved(page);
  expect(decode(ends[1]!)[5]).toBe(-1);
  expect(decode(ends[1]!)[25]).toBe(1);
  await expect(page.locator('.surface text').first()).toHaveText('1');
});

test('Red comes in from the bar', async ({ page }) => {
  await open(page, 'AA....e.c...Ee...C.E....b.', 'Red', [3, 2]);
  await expect(place(page, -1, 25)).toHaveAccessibleName('Bar, 1 red. Selected');
  await place(page, -1, 23).click();
  await expect(page.getByText(/^bar\/23 played/)).toBeVisible();
});

test('Red bears off at the top, and wins', async ({ page }) => {
  await open(page, '.o..................A....'.padEnd(26, '.'), 'Red', [6, 5]);
  const tray = (await page.locator('[data-place="off"]').boundingBox())!;
  const board = (await page.locator('.surface').boundingBox())!;
  expect(tray.y).toBeLessThan(board.y + 5);
  await enter(page);
  await expect(page.getByRole('heading', { name: 'Red won a gammon!' })).toBeVisible();
  await expect(page.getByText('By 15 pips. White didn’t bear off a single checker, so it counts double.')).toBeVisible();
  await button(page, 'Change how you sit').click();
  await expect(button(page, 'Play')).toBeVisible();
});

test('says so when Red can’t move', async ({ page }) => {
  await open(page, 'Abbbbbb............N......', 'Red', [6, 5]);
  await expect(page.getByText('Red rolled 6-5, but can’t move.')).toBeVisible();
  await button(page, 'Carry on').click();
  await turn(page, 'White');
  expect((await saved(page)).ends).toHaveLength(2);
});

test('a roll is kept when the app closes, and never made early', async ({ page }) => {
  await open(page, START, 'Red', undefined);
  await page.reload();
  expect((await saved(page)).rolls).toHaveLength(1);
  await expect(button(page, 'Start again')).toBeVisible();
  await button(page, 'Carry on with your game').click();
  await button(page, 'Roll').click();
  await expect(page.getByText(/^Red rolled/)).toBeVisible();
  const before = await saved(page);
  expect(before.rolls).toHaveLength(2);
  expect(before.level).toBeUndefined();
  await page.goto('');
  await page.getByRole('link', { name: /Two players.*Carry on/ }).click();
  await button(page, 'Carry on with your game').click();
  await turn(page, 'Red');
  await expect(button(page, 'Roll')).toHaveCount(0);
  expect(await saved(page)).toEqual(before);
});

test('works offline after visiting another page @base', async ({ page, context }) => {
  await page.goto('on-a-roll');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.goto('two-players');
  await button(page, 'Play').click();
  await button(page, 'Roll').click();
  await enter(page);
  await button(page, 'Roll').click();
  await expect.poll(async () => (await saved(page)).rolls.length).toBe(2);
});

/** A position with checkers borne off, so there are trays, and long moves to describe. */
const LATE = '.cccbbb............CCCBBB.';
for (const [width, height] of [[360, 640], [390, 780], [667, 320]] as const) {
  for (const at of [START, LATE]) {
    test(`opposite turns the words and not the board, at ${width} by ${height}, ${at === LATE ? 'late' : 'early'}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, at, 'White', [2, 2], 'opposite');
      if (at === LATE) await expect(page.locator('[data-place="off"]')).toBeVisible();
      const spot = () => page.locator('.surface').boundingBox();
      const checkers = () => page.locator('.checker').evaluateAll((all) => all.map((c) => (c as SVGElement).style.transform).sort());
      const where = await spot();
      const middle = async (name: string) => {
        const box = (await button(page, name).boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        // Clear of the board.
        expect(box.y >= where!.y + where!.height || box.y + box.height <= where!.y || box.x >= where!.x + where!.width).toBe(true);
        return box.y + box.height / 2;
      };
      const fits = async () => {
        expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
        // Nothing with words in it runs into the board or out of its space.
        const clash = await page.evaluate(() => {
          const board = document.querySelector('.surface')!.getBoundingClientRect();
          return [...document.querySelectorAll('.head *, .below *')].filter((el) => {
            const b = el.getBoundingClientRect();
            return b.width && b.top < board.bottom - 1 && b.bottom > board.top + 1 && b.left < board.right - 1;
          }).map((el) => el.className || el.textContent);
        });
        expect(clash).toEqual([]);
      };
      const angle = (selector: string) => page.locator(selector).evaluate((el) => getComputedStyle(el).rotate);
      expect(await middle('Confirm move')).toBeGreaterThan(height / 2);
      await fits();
      await enter(page);
      await turn(page, 'Red');
      expect(await spot()).toEqual(where);
      expect(await angle('.head')).toBe('180deg');
      expect(await angle('.below')).toBe('180deg');
      expect(await middle('Roll')).toBeLessThan(height / 2);
      const seen = await checkers();
      await button(page, 'Roll').click();
      await expect(page.getByText(/^Red rolled/)).toBeVisible();
      expect(await spot()).toEqual(where);
      expect(await checkers()).toEqual(seen);
      await middle('Confirm move');
      await fits();
      // At their own edge even while the words describe a move.
      await enter(page);
      await turn(page, 'White');
      expect(await spot()).toEqual(where);
      expect(await angle('.head')).toBe('none');
    });
  }
  test(`side by side fits ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, LATE, 'Red', [6, 5]);
    const box = (await button(page, 'Confirm move').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await enter(page);
    await turn(page, 'White');
    expect(off(decode((await saved(page)).ends[1]!), -1)).toBeGreaterThan(0);
  });
}

test('presses count for Red while checkers are still sliding', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, START, 'Red', [6, 4]);
  await expect(place(page, -1, 24)).toBeEnabled();
  await page.evaluate(() => {
    for (const one of [1, 11, 'Undo', 'Undo', 1, 11, 'Confirm move', 'Roll']) {
      const el = typeof one === 'number' ? document.querySelector<HTMLElement>(`[data-place="${one}"]`) : [...document.querySelectorAll('button')].find((b) => b.textContent === one);
      el?.click();
    }
  });
  await expect.poll(async () => (await saved(page)).ends[1]).toBe(encode(flip(decode('.B....e.c...Ee...C.E....b.'.replace('e...C.E....b', 'ea..C.E....a')))));
});
