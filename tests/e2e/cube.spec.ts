import { expect, test, type Page } from '@playwright/test';
import { encode, flip } from '../../src/core/position.ts';
import { Turn } from '../../src/core/rules.ts';
import { cubeOf } from '../../src/game/cube.ts';
import { START, position, result, sideAt, type Match } from '../../src/game/match.ts';
import { LAUNCH_NOON } from '../play.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
const slot = (people: boolean) => `pipped:free-play:${people ? 'pass:' : ''}current`;
const saved = (page: Page, people = false): Promise<Match> => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), slot(people));
const says = (page: Page, words: string | RegExp) => expect(page.locator('.say')).toHaveText(words);
const cube = (page: Page, words: string) => expect(page.locator('.board .sr-only')).toContainText(words);

function board(white: Record<number, number>, red: Record<number, number>): string {
  const p = Array<number>(26).fill(0);
  for (const [at, n] of Object.entries(white)) p[Number(at)] = n;
  for (const [at, n] of Object.entries(red)) p[25 - Number(at)] = -n;
  return encode(p);
}
const AHEAD = { 12: 2, 10: 2, 8: 3, 6: 4, 5: 2, 4: 2 };
const BEHIND = { 12: 3, 11: 3, 8: 3, 6: 3, 5: 2, 3: 1 };
/** White wins about four in five, or Red does. */
const winning = board(AHEAD, BEHIND);
const losing = board(BEHIND, AHEAD);

/** Opens a game with one turn finished, White to roll next unless told otherwise. */
async function open(page: Page, at: string, extra: Partial<Match> = {}, { next = 'White', people = false, seats = 'side' } = {}): Promise<void> {
  if (!page.url().includes('free-play')) await page.goto('free-play');
  const match = { schema: 1, ...(!people && { level: 'hard' }), startedOn: '2026-12-24', rolls: [next === 'White' ? [1, 6] : [6, 1]], ends: [at], cube: { doubles: [] }, ...extra };
  await page.evaluate(([k, m, o, s]) => {
    localStorage.setItem(k!, m!);
    localStorage.setItem('pipped:free-play:opponent', o!);
    localStorage.setItem('pipped:free-play:seats', s!);
  }, [slot(people), JSON.stringify(match), people ? 'pass' : 'computer', seats]);
  await page.reload();
  await button(page, /^Carry on/).click();
}

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  (page as any).problems = problems;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
});
test.afterEach(({ page }) => expect((page as any).problems).toEqual([]));

test('is off unless you want it, and remembered', async ({ page }) => {
  await page.goto('free-play');
  const toggle = page.getByRole('switch', { name: 'Doubling cube' });
  await expect(toggle).not.toBeChecked();
  await button(page, 'Play').click();
  await expect.poll(async () => (await saved(page))?.rolls.length).toBeGreaterThan(0);
  expect(await saved(page)).not.toHaveProperty('cube');
  await page.goto('free-play');
  await toggle.click();
  await page.reload();
  await expect(toggle).toBeChecked();
  await button(page, 'Start again').click();
  await expect.poll(async () => (await saved(page)).cube).toEqual({ doubles: [] });
  await cube(page, 'The doubling cube is on 1, for either side to use.');
});

test('the computer takes a fair double, then owns the cube', async ({ page }) => {
  await open(page, START);
  await heading(page, 'Your turn');
  await says(page, 'Roll when you’re ready, or double first.');
  await button(page, 'Double to 2').click();
  await says(page, 'The computer takes. Roll when you’re ready.');
  await cube(page, 'The doubling cube is on 2, and only Red can use it.');
  await expect(button(page, /^Double to/)).toHaveCount(0);
  await button(page, 'Roll').click();
  await says(page, /^You rolled/);
  expect((await saved(page)).cube!.doubles).toEqual([{ turn: 1, taken: true }]);
  // From now on there's nothing to decide before rolling.
  await expect(button(page, 'Confirm move')).toBeVisible();
});

test('the computer drops a double it should, and the game counts', async ({ page }) => {
  await open(page, winning);
  await button(page, 'Double to 2').click();
  await heading(page, 'You won!');
  await expect(page.getByText('The computer dropped the double.')).toBeVisible();
  await expect(page.getByText('You’ve won 1 of 1 on Hard.')).toBeVisible();
  await page.getByText('Every roll and move').click();
  await expect(page.locator('.record')).toContainText('You doubled to 2, dropped.');
  await button(page, 'Play again').click();
  await expect.poll(async () => (await saved(page)).cube).toEqual({ doubles: [] });
});

test('the computer doubles when it’s right, and a reload can’t avoid the answer', async ({ page }) => {
  await open(page, losing, {}, { next: 'Red' });
  await heading(page, 'Computer doubles');
  await says(page, 'Take it and play for 2, or drop it and lose 1 point.');
  await cube(page, 'A double to 2 is offered.');
  await page.reload();
  await button(page, /^Carry on/).click();
  await heading(page, 'Computer doubles');
  await button(page, 'Take').click();
  await heading(page, 'Your turn');
  await cube(page, 'The doubling cube is on 2, and only White can use it.');
  expect((await saved(page)).cube!.doubles).toEqual([{ turn: 1, taken: true }]);

  await open(page, losing, {}, { next: 'Red' });
  await button(page, 'Drop').click();
  await heading(page, 'The computer won');
  await expect(page.getByText('You dropped the double.')).toBeVisible();
});

test('the tutor says when to double, and why', async ({ page }) => {
  await open(page, winning, { tutor: [1] });
  await heading(page, 'Time to double');
  await expect(page.getByText(/^You win about 8\d% .* the computer should drop, so you’d win 1 point now/)).toBeVisible();
  expect((await saved(page)).helped).toBe(true);
  // Its advice can be ignored.
  await button(page, 'Roll').click();
  await says(page, /^You rolled/);
  await expect(page.getByRole('switch', { name: 'Tutor' })).toBeEnabled();
});

test('the tutor stops a double that’s too early, and stays quiet about rolling', async ({ page }) => {
  await open(page, START, { tutor: [1] });
  await button(page, 'Double to 2').click();
  await heading(page, 'Too early to double');
  await expect(page.getByText(/only the computer could double next\. It would cost about 0\.\d+ points a game\.$/)).toBeVisible();
  await button(page, 'Double to 2').click();
  await says(page, 'The computer takes. Roll when you’re ready.');

  await open(page, START, { tutor: [1] });
  await button(page, 'Roll').click();
  await says(page, /^You rolled/);
  expect((await saved(page)).helped).toBeUndefined();
});

test('the tutor can be turned on while deciding', async ({ page }) => {
  await open(page, losing, {}, { next: 'Red' });
  await heading(page, 'Computer doubles');
  await page.getByRole('switch', { name: 'Tutor' }).click();
  await heading(page, 'Drop it');
  await expect(page.getByText(/^You win about \d+% .* Better to lose 1 point than play on for 2 points\.$/)).toBeVisible();
  await button(page, 'Take').click();
  await cube(page, 'only White can use it');
});

test('if the tutor fails, doubling still works', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: any, ...rest: any[]) {
      return post.call(this, message.kind === 'cube' ? { ...message, position: 'x' } : message, ...(rest as [any]));
    };
  });
  await open(page, winning, { tutor: [1] }, { people: true });
  await button(page, 'Double to 2').click();
  await heading(page, 'White doubles');
});

for (const seats of ['side', 'opposite']) {
  test(`between two people, ${seats}`, async ({ page }) => {
    await open(page, winning, { race: { to: 5, before: [2, 1] }, tutor: [-1] }, { people: true, seats });
    // White's tutor is off, and Red's is on.
    await says(page, 'Roll when you’re ready, White, or double first.');
    await button(page, 'Double to 2').click();
    await heading(page, 'Drop it');
    await expect(page.locator('.below')).toHaveClass(seats === 'opposite' ? /turned/ : /^below$/);
    await button(page, 'Take').click();
    await heading(page, 'White’s turn');
    await says(page, 'Red takes. Roll when you’re ready, White.');
    await expect(page.locator('.turned')).toHaveCount(0);
    await button(page, 'Roll').click();
    await cube(page, 'The doubling cube is on 2, and only Red can use it.');

    await open(page, winning, { race: { to: 5, before: [3, 1] } }, { people: true, seats });
    await button(page, 'Double to 2').click();
    await says(page, 'Red, take it and play for 2, or drop it and lose 1 point.');
    await button(page, 'Drop').click();
    await heading(page, 'White won!');
    await expect(page.locator('.say')).toHaveText('Red dropped the double. That’s 1 point. No doubling in the next game: it’s the Crawford game.');
    await button(page, 'Next game').click();
    await expect(page.locator('.race')).toHaveText('Crawford · 4–1 to 5');
    await expect(page.locator('.surface .cube')).toHaveCount(0);
    await button(page, 'Roll').click();
    await expect.poll(async () => (await saved(page, true)).cube).toEqual({ doubles: [], crawford: true });
  });
}

test('gammons count on top of the cube, and nobody can double for nothing', async ({ page }) => {
  await open(page, '.a...................O....', { race: { to: 7, before: [1, 1] }, rolls: [[1, 6], [6, 5]], cube: { doubles: [{ turn: 1, taken: true }] } });
  await page.locator('[data-place="1"]').click();
  await page.locator('[data-place="off"]').click();
  await button(page, 'Confirm move').click();
  await heading(page, 'You won a gammon!');
  await expect(page.locator('.say')).toContainText('With the cube on 2, that’s 4 points.');
  await expect(page.locator('.tally')).toHaveText('You 5 First to 7 The computer 1');

  // White needs only one more, so rolls straight away.
  await open(page, START, { race: { to: 3, before: [2, 1] } });
  await says(page, /^You rolled/);
});

test('a whole game with doubling whenever possible', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, START, {}, { people: true });
  for (let i = 0; i < 400; i++) {
    const match = await saved(page, true);
    if (result(match)) break;
    const turn = match.ends.length;
    const side = sideAt(match, turn);
    if (match.rolls.length === turn) {
      const double = button(page, /^Double to/);
      await button(page, 'Roll').waitFor();
      if (await double.count()) {
        await double.click();
        await button(page, 'Take').click();
        await says(page, /takes\. Roll/);
      }
      await button(page, 'Roll').click();
      await expect.poll(async () => (await saved(page, true)).rolls.length).toBe(turn + 1);
      continue;
    }
    const at = side === 1 ? position(match) : flip(position(match));
    const steps = [...new Turn(at, match.rolls[turn]!).results().values()][0]!;
    if (!steps.length) await button(page, 'Carry on').click();
    for (const { from, to } of steps) {
      const place = (n: number) => page.locator(`[data-place="${side === 1 || n === 25 ? n : 25 - n}"]`);
      if (!/Selected$/.test((await place(from).getAttribute('aria-label')) ?? '')) await place(from).click();
      await (to === 0 ? page.locator('[data-place="off"]') : place(to)).click();
    }
    if (steps.length) await button(page, 'Confirm move').click();
    await expect.poll(async () => (await saved(page, true)).ends.length).toBe(turn + 1);
  }
  const match = await saved(page, true);
  expect(cubeOf(match).value).toBe(64);
  await expect(page.getByText(/With the cube on 64, that’s (64|128|192) points\./)).toBeVisible();
});

for (const [width, height] of [[390, 780], [360, 640], [320, 568], [667, 320]] as const) {
  test(`advice fits a ${width} by ${height} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const fits = async (...names: string[]) => {
      for (const name of names) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
    };
    await open(page, START, { tutor: [1] });
    await fits('Double to 2', 'Roll');
    await button(page, 'Double to 2').click();
    await heading(page, 'Too early to double');
    await fits('Double to 2', 'Roll');
    await open(page, board({ 6: 4, 5: 2, 4: 2, 8: 3, 13: 3, 24: 1 }, { 25: 2, 13: 5, 8: 3, 6: 5 }), { tutor: [1], race: { to: 7, before: [2, 1] } });
    await heading(page, 'Too good to double');
    await fits('Double to 2', 'Roll');
    await open(page, losing, { tutor: [-1, 1], race: { to: 7, before: [2, 1] } }, { next: 'Red', people: true, seats: 'opposite' });
    await heading(page, 'Time to double');
    await fits('Double to 2', 'Roll');
    await button(page, 'Double to 2').click();
    await heading(page, 'Drop it');
    await fits('Take', 'Drop');
  });
}
