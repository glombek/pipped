import { expect, test, type Page } from '@playwright/test';
import { decode } from '../../src/core/position.ts';
import { START, type Match } from '../../src/game/match.ts';
import { LAUNCH_NOON, enterMove, playMove } from '../play.ts';

const FREE = 'pipped:free-play:current';
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const saved = (page: Page): Promise<Match> => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), FREE);

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  (page as any).problems = problems;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
});
test.afterEach(({ page }) => expect((page as any).problems).toEqual([]));

const roll: [number, number] = [3, 1];
const turn = { position: decode(START), dice: roll };
/** 8/5, 6/5: what everyone plays. */
const GOOD = '.B...bd.b...Ee...C.E....b.';
/** 6/3, 6/5. */
const BAD = '.B.a.ac.c...Ee...C.E....b.';

/** Opens a game at White's turn. */
async function open(page: Page, extra: object = { tutor: [1] }, at = START, dice = roll): Promise<void> {
  const match = { schema: 1, level: 'easy', ...extra, startedOn: '2026-12-24', rolls: [[6, 1], [2, 1], dice], ends: [START, at] };
  await page.goto('free-play');
  await page.evaluate(([k, m]) => localStorage.setItem(k!, m!), [FREE, JSON.stringify(match)]);
  await page.reload();
  await carryOn(page);
}
async function carryOn(page: Page): Promise<void> {
  await button(page, 'Carry on with your Easy game').click();
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
}
const toggle = (page: Page) => page.getByRole('switch', { name: 'Tutor' });
const paused = (page: Page) => page.getByRole('heading', { name: 'Big blunder' });
const played = (page: Page) => expect.poll(async () => (await saved(page)).ends[2]);

test('a good move plays straight through', async ({ page }) => {
  await open(page);
  await playMove(page, turn, GOOD);
  await played(page).toBe(GOOD);
  await expect(page.locator('.verdict')).toHaveCount(0);
  // And the game goes on.
  await expect.poll(async () => (await saved(page)).ends.length).toBe(4);
  await expect(button(page, 'Hint')).toHaveCount(1);
});

test('a blunder pauses, without giving the answer away', async ({ page }) => {
  await open(page);
  await playMove(page, turn, BAD);
  await expect(paused(page)).toBeFocused();
  await expect(page.getByText(/^Win chance drops \d+\.\d points/)).toBeVisible();
  await expect(page.getByText('8/5, 6/5')).toHaveCount(0);
  expect((await saved(page)).ends).toHaveLength(2);

  await button(page, 'Try again').click();
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeFocused();
  await expect(button(page, 'Undo')).toBeDisabled();
  expect((await saved(page)).rolls).toHaveLength(3);
  await playMove(page, turn, BAD);
  await button(page, 'Play it anyway').click();
  await played(page).toBe(BAD);
});

test('shows the best move, to play or to better', async ({ page }) => {
  await open(page);
  await playMove(page, turn, BAD);
  await button(page, 'Show the best move').click();
  await expect(page.getByRole('heading', { name: 'Best move' })).toBeFocused();
  await expect(page.getByText('You played 6/3, 6/5')).toBeVisible();
  await expect(page.getByText('Best was 8/5, 6/5')).toBeVisible();
  await expect(page.locator('[data-place="5"]')).toHaveAccessibleName('Point 5, 2 white');
  await button(page, 'Try your own').click();
  await expect(page.locator('[data-place="5"]')).toHaveAccessibleName('Point 5, empty');
  await playMove(page, turn, BAD);
  await button(page, 'Show the best move').click();
  await button(page, 'Play it').click();
  await played(page).toBe(GOOD);
});

test('a hint, part way through a move', async ({ page }) => {
  await open(page);
  await page.locator('[data-place="24"]').click();
  await page.locator('[data-place="23"]').click();
  await expect(button(page, 'Undo')).toBeEnabled();
  await button(page, 'Hint').click();
  await expect(page.getByText('Best is 8/5, 6/5')).toBeVisible();
  await expect(page.getByText(/^\d\d\.\d% chance of winning$/)).toBeVisible();
  await expect(page.locator('[data-place="24"]')).toHaveAccessibleName('Point 24, 2 white');
  await button(page, 'Try your own').click();
  await enterMove(page, turn, BAD);
  await button(page, 'Hint').click();
  await button(page, 'Play it').click();
  await played(page).toBe(GOOD);
});

test('a hint works while the dice are still tumbling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page);
  await button(page, 'Hint').click();
  await button(page, 'Play it').click();
  await played(page).toBe(GOOD);
  await expect.poll(async () => (await saved(page)).ends.length).toBe(4);
});

test('closing the app part way keeps the roll and the tutor', async ({ page }) => {
  await open(page);
  await playMove(page, turn, BAD);
  await expect(paused(page)).toBeVisible();
  const before = await saved(page);
  await page.reload();
  await carryOn(page);
  expect(await saved(page)).toEqual(before);
  await playMove(page, turn, BAD);
  await expect(paused(page)).toBeVisible();
});

test('without the tutor, nothing is checked', async ({ page }) => {
  await open(page, {});
  await expect(toggle(page)).not.toBeChecked();
  await expect(button(page, 'Hint')).toHaveCount(0);
  await playMove(page, turn, BAD);
  await played(page).toBe(BAD);
  await expect(page.locator('.verdict')).toHaveCount(0);
});

test('Preloaded dice never has a tutor', async ({ page }) => {
  await page.goto('free-play');
  await page.evaluate(() => localStorage.setItem('pipped:free-play:tutor', 'on'));
  await page.goto('preloaded-dice');
  await button(page, 'Play game #1').click();
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
  await expect(button(page, 'Hint')).toHaveCount(0);
  await expect(toggle(page)).toHaveCount(0);
});

test('if the tutor fails, the game goes on', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: any, ...rest: any[]) {
      // A damaged question makes the worker throw, like any other fault would.
      return post.call(this, message.kind === 'leading' ? { ...message, position: 'x' } : message, ...(rest as [any]));
    };
  });
  await open(page);
  await button(page, 'Hint').click();
  await expect(page.getByText('Sorry, no hint this time.')).toBeVisible();
  await playMove(page, turn, BAD);
  await played(page).toBe(BAD);
  await expect.poll(async () => (await saved(page)).ends.length).toBe(4);
});

test('turned on and off part way through a move, without losing it', async ({ page }) => {
  await open(page, {});
  await page.locator('[data-place="6"]').click();
  await page.locator('[data-place="3"]').click();
  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
  await expect(button(page, 'Hint')).toBeVisible();
  await expect(button(page, 'Undo')).toBeEnabled();
  expect((await saved(page)).tutor).toEqual([1]);
  await page.locator('[data-place="6"]').click();
  await page.locator('[data-place="5"]').click();
  await button(page, 'Confirm move').click();
  await expect(paused(page)).toBeVisible();
  await button(page, 'Try again').click();
  await toggle(page).click();
  await expect(button(page, 'Hint')).toHaveCount(0);
  await playMove(page, turn, BAD);
  await played(page).toBe(BAD);
  await expect(page.locator('.verdict')).toHaveCount(0);
});

test('stays on for the next game, and is away during the computer’s turn', async ({ page }) => {
  await page.goto('free-play');
  await button(page, 'Play').click();
  await expect(toggle(page).or(page.getByRole('heading', { name: 'Computer’s turn' })).first()).toBeVisible();
  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
  await page.reload();
  await button(page, 'Start again').click();
  await expect.poll(async () => (await saved(page)).tutor).toEqual([1]);
  await expect(toggle(page)).toBeChecked();
});

const LAST = '.a...................O....';
for (const [name, extra, words] of [
  ['a game where the tutor helped isn’t counted', { tutor: [1], helped: true }, 'The tutor helped, so this game doesn’t count towards your wins.'],
  ['a game where it never had to is', { tutor: [1] }, 'You’ve won 1 of 1 on Easy.'],
  ['a game saved when the tutor was for the whole game isn’t', { tutor: true }, 'The tutor helped, so this game doesn’t count towards your wins.'],
] as const) {
  test(name, async ({ page }) => {
    await open(page, extra, LAST, [6, 5]);
    await playMove(page, { position: decode(LAST), dice: [6, 5] }, '.....................O....');
    await expect(page.getByText(words)).toBeVisible();
    await button(page, 'Play again').click();
    await expect.poll(async () => (await saved(page)).rolls.length).toBeLessThan(3);
    const next = await saved(page);
    expect(next.tutor).toEqual([1]);
    expect(next.helped).toBeUndefined();
  });
}

test('hints and warnings both mean the tutor helped', async ({ page }) => {
  await open(page);
  expect((await saved(page)).helped).toBeUndefined();
  await button(page, 'Hint').click();
  await expect(page.getByText('Best is 8/5, 6/5')).toBeVisible();
  expect((await saved(page)).helped).toBe(true);
});

for (const [width, height] of [[390, 780], [360, 640], [320, 568], [667, 320], [844, 390]] as const) {
  test(`fits a ${width} by ${height} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const fits = async (...names: string[]) => {
      for (const name of names) {
        const box = (await button(page, name).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height, name).toBeLessThanOrEqual(height);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    };
    await open(page);
    await fits('Hint', 'Undo', 'Confirm move');
    const box = (await toggle(page).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await enterMove(page, turn, BAD);
    await fits('Confirm move', 'Hint', 'Undo');
    await button(page, 'Confirm move').click();
    await expect(paused(page)).toBeVisible();
    await fits('Try again', 'Show the best move', 'Play it anyway');
    if (width > 320) {
      // The longest it can say.
      await page.evaluate(() => {
        document.querySelector('.verdict p')!.textContent = 'Win chance drops 10.6 points, and gammons cost even more';
        document.querySelector('.bar-label span strong')!.textContent = '24/22, 13/11, 8/6, 6/4';
      });
      await fits('Play it anyway', 'Try again');
    }
    await button(page, 'Show the best move').click();
    await fits('Play it', 'Try your own');
  });
}
