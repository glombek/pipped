import { expect, test, type Page } from '@playwright/test';
import { START, type Match } from '../../src/game/match.ts';
import { LAUNCH_NOON } from '../play.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const FREE = 'pipped:free-play:current';
const saved = (page: Page): Promise<Match> => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), FREE);
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

type Race = NonNullable<Match['race']>;
/** One roll from White winning a single game or a gammon, or from Red winning. */
const plain = '.a...................N....';
const gammon = '.a...................O....';
const lost = '.n......................A.';

const nearly = (at: string, race?: Race) => {
  const first = at === lost ? [1, 6] : [6, 1];
  return { schema: 1, level: 'easy', ...(race && { race }), startedOn: '2026-12-24', rolls: [first, [2, 1], [6, 5]], ends: [START, at] };
};

/** Puts a game in place and opens it from the start screen. */
async function carryOn(page: Page, at: string, race?: Race): Promise<void> {
  if (!page.url().includes('free-play')) await page.goto('free-play');
  await page.evaluate(([k, m]) => localStorage.setItem(k!, m!), [FREE, JSON.stringify(nearly(at, race))]);
  await page.reload();
  await button(page, `Carry on with your Easy ${race ? 'match' : 'game'}`).click();
}

async function bearOff(page: Page): Promise<void> {
  await page.locator('[data-place="1"]').click();
  await page.locator('[data-place="off"]').click();
  await button(page, 'Confirm move').click();
}

const score = (page: Page, words: string) => expect(page.locator('.tally')).toHaveText(words);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  (page as any).problems = problems;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
});
test.afterEach(({ page }) => expect((page as any).problems).toEqual([]));

test('one game is still what you get unless you ask', async ({ page }) => {
  await page.goto('free-play');
  await expect(button(page, 'One game')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Play').click();
  await expect.poll(async () => (await saved(page))?.rolls.length).toBeGreaterThan(0);
  expect(await saved(page)).not.toHaveProperty('race');
  await expect(page.locator('.number')).toHaveText('Medium');
  await carryOn(page, plain);
  await bearOff(page);
  await expect(heading(page, 'You won!')).toBeVisible();
  await expect(page.locator('.tally')).toHaveCount(0);
  await expect(button(page, 'Play again')).toBeVisible();
  await expect(button(page, 'Next game')).toHaveCount(0);
  await page.goto('');
  await expect(page.getByRole('link', { name: /Free play.*Play/ })).toBeVisible();
});

test('the length is remembered, and starts a match', async ({ page }) => {
  await page.goto('free-play');
  await button(page, '5 points').click();
  await page.reload();
  await expect(button(page, '5 points')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Play').click();
  await expect(page.locator('.number')).toHaveText('Medium · 0–0 to 5');
  await expect.poll(async () => (await saved(page))?.race).toEqual({ to: 5, before: [0, 0] });
});

test('a match to 3, left between games, then won', async ({ page }) => {
  await carryOn(page, plain, { to: 3, before: [0, 0] });
  await expect(page.locator('.number')).toHaveText('Easy · 0–0 to 3');
  await bearOff(page);
  await expect(heading(page, 'You won!')).toBeVisible();
  await expect(page.getByText(/^By \d+ pips?\. That’s 1 point\.$/)).toBeVisible();
  await score(page, 'You 1 First to 3 The computer 0');
  await expect(page.getByText('Counting every game, you’ve won 1 of 1 on Easy.')).toBeVisible();

  // Away and back, more than once, without the point being lost or counted again.
  for (let i = 0; i < 2; i++) {
    await page.goto('');
    await page.getByRole('link', { name: /Free play.*Carry on/ }).click();
    await button(page, 'Carry on with your Easy match').click();
    await score(page, 'You 1 First to 3 The computer 0');
    await expect(page.getByText('Counting every game, you’ve won 1 of 1 on Easy.')).toBeVisible();
  }
  await button(page, 'Next game').click();
  await expect(page.locator('.number')).toHaveText('Easy · 1–0 to 3');
  await expect.poll(async () => (await saved(page)).race).toEqual({ to: 3, before: [1, 0] });
  expect((await saved(page)).ends.length).toBeLessThan(2);
  // Closed just after the first roll: still 1–0.
  await page.reload();
  await button(page, 'Carry on with your Easy match').click();
  await expect(page.locator('.number')).toHaveText('Easy · 1–0 to 3');

  // The computer wins one, then a gammon takes it past the target.
  await carryOn(page, lost, { to: 3, before: [1, 0] });
  await expect(heading(page, 'The computer won')).toBeVisible();
  await score(page, 'You 1 First to 3 The computer 1');
  await carryOn(page, gammon, { to: 3, before: [2, 1] });
  await bearOff(page);
  await expect(heading(page, 'You won the match!')).toBeVisible();
  await expect(page.getByText('The last game was worth 2 points, for a gammon.')).toBeVisible();
  await score(page, 'You 4 Final The computer 1');
  await expect(page.getByText('Counting every game, you’ve won 2 of 3 on Easy.')).toBeVisible();
  await expect(button(page, 'Next game')).toHaveCount(0);
  const record = await saved(page);
  await button(page, 'Play again').click();
  await expect(page.locator('.number')).toHaveText('Easy · 0–0 to 3');
  await expect.poll(async () => (await saved(page)).race).toEqual({ to: 3, before: [0, 0] });

  // Once it's over, there's nothing to carry on with.
  await page.goto('free-play');
  await page.evaluate(([k, m]) => localStorage.setItem(k!, m!), [FREE, JSON.stringify(record)]);
  await page.reload();
  await expect(button(page, 'Play')).toBeVisible();
  await expect(button(page, /^Carry on/)).toHaveCount(0);
});

test('a gammon counts 2 between games', async ({ page }) => {
  await carryOn(page, gammon, { to: 7, before: [1, 3] });
  await bearOff(page);
  await expect(heading(page, 'You won a gammon!')).toBeVisible();
  await expect(page.getByText(/counts double\. That’s 2 points\.$/)).toBeVisible();
  await score(page, 'You 3 First to 7 The computer 3');
});

test('the computer can win the match', async ({ page }) => {
  await carryOn(page, lost, { to: 3, before: [2, 2] });
  await expect(heading(page, 'The computer won the match')).toBeVisible();
  await score(page, 'You 2 Final The computer 3');
});

for (const [width, height] of [[320, 568], [360, 640], [667, 320]] as const) {
  test(`a match fits at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('free-play');
    // Each length on a line of its own words, all in one row.
    const boxes = await page.locator('.lengths button').evaluateAll((all) => all.map((el) => [el.getBoundingClientRect().top, el.scrollWidth - el.clientWidth]));
    expect(new Set(boxes.map(([top]) => top)).size).toBe(1);
    expect(boxes.every(([, over]) => over! <= 0)).toBe(true);
    if (height > width) await expect(button(page, 'Play')).toBeInViewport({ ratio: 1 });
    await fits(page);

    await carryOn(page, '.B....e.c...Ee...C.E....b.', { to: 7, before: [6, 6] });
    await expect(page.getByText('Easy · 6–6 to 7')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-place="24"]')).toBeEnabled();
    await page.locator('[data-place="24"]').click();
    await page.locator('[data-place="13"]').click();
    await expect(button(page, 'Confirm move')).toBeEnabled();
    await expect(button(page, 'Confirm move')).toBeInViewport({ ratio: 1 });
    // About as much as is ever said at once.
    await page.locator('.say').evaluate((el) => (el.textContent = 'Computer played bar/20*, 13/8*, 6/1*(2). You rolled 6-5, but can’t move.'));
    await expect(button(page, 'Confirm move')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
    await fits(page);

    await carryOn(page, gammon, { to: 7, before: [4, 6] });
    await bearOff(page);
    await expect(button(page, 'Next game')).toBeVisible();
    await expect(page.locator('.tally')).toBeInViewport({ ratio: 1 });
    await fits(page);
  });
}

for (const [who, opponent, opposite] of [['you', 'computer', false], ['White', 'pass', false], ['Red', 'pass', true]] as const) {
  test(`the opening dice start in each half, then go to whoever won: ${who}${opposite ? ', sitting opposite' : ''}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('free-play');
    const pass = opponent === 'pass';
    const rolls = [who === 'Red' ? [2, 5] : [5, 2]];
    await page.evaluate(([key, match, seats, who]) => {
      localStorage.setItem(key!, match!);
      localStorage.setItem('pipped:free-play:seats', seats!);
      localStorage.setItem('pipped:free-play:opponent', who!);
    }, [`pipped:free-play:${pass ? 'pass:' : ''}current`, JSON.stringify({ schema: 1, ...(!pass && { level: 'easy' }), startedOn: '2026-12-24', rolls, ends: [] }), opposite ? 'opposite' : 'side', opponent]);
    await page.reload();
    await page.getByRole('button', { name: /^Carry on with your (Easy )?game$/ }).click();
    const board = (await page.locator('.surface').boundingBox())!;
    const middle = board.x + board.width / 2;
    // All in one go, as the dice are drawn afresh while they tumble.
    const at = (side: number) => page.evaluate((s) => {
      const { x, width } = document.querySelector(`.opening[data-side="${s}"]`)!.getBoundingClientRect();
      return x + width / 2;
    }, side);
    await expect(page.getByRole('heading', { name: 'Who starts?' })).toBeVisible();
    expect(await at(1)).toBeGreaterThan(middle);
    expect(await at(-1)).toBeLessThan(middle);
    const shot = async (i: number) => process.env.SHOTS && (await page.locator('.surface').screenshot({ path: `${process.env.SHOTS}/roll-${who}-${i}.png` }));
    await page.waitForTimeout(800);
    await shot(1);
    await expect(page.locator('.opening.taken')).toHaveCount(2);
    await page.waitForTimeout(250);
    await shot(2);
    // What's on each die, from the left.
    const faces = () => page.evaluate(() => [...document.querySelectorAll('.surface svg > g:last-child > g')]
      .map((g) => ({ x: g.getBoundingClientRect().x, spots: (g.querySelector('.own') ?? g).querySelectorAll('circle').length }))
      .sort((a, b) => a.x - b.x).map(({ spots }) => spots));
    expect(await faces()).toEqual([rolls[0]![1], rolls[0]![0]]);
    await expect(page.getByText(pass ? `White rolled ${rolls[0]![0]} and Red ${rolls[0]![1]}, so ${who} starts.` : 'You rolled 5 and the computer 2, so you start.')).toBeVisible();
    await expect(page.locator('.opening')).toHaveCount(0);
    expect(await faces()).toEqual([rolls[0]![1], rolls[0]![0]]);
    await shot(3);
  });
}

test('the computer’s move stays marked while you roll, until the next tap', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('free-play');
  await page.evaluate(([k, m]) => localStorage.setItem(k!, m!), [FREE, JSON.stringify({ schema: 1, level: 'easy', startedOn: '2026-12-24', rolls: [[2, 5]], ends: [] })]);
  await page.reload();
  await button(page, 'Carry on with your Easy game').click();
  // From the moment the first checker sets off, before anything says what was played.
  const first = await page.waitForFunction(() => {
    const landed = document.querySelector('.surface .landed');
    // On its way: the glow goes with the checker.
    return landed?.closest('.checker') && { left: document.querySelectorAll('.surface .left').length, words: document.querySelector('.say')!.textContent };
  }, undefined, { timeout: 15_000 });
  if (process.env.SHOTS) await page.locator('.surface').screenshot({ path: `${process.env.SHOTS}/mid.png` });
  expect(await first.jsonValue()).toEqual({ left: 1, words: 'You rolled 2 and the computer 5, so it starts. ' });
  await expect(page.getByText(/^Computer played .* You rolled/)).toBeVisible();
  await expect(page.locator('.place:enabled').first()).toBeEnabled();
  const marked = await page.locator('.surface .landed').count();
  expect(marked).toBeGreaterThan(0);
  await expect(page.locator('.surface .left')).toHaveCount(marked);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/last-free.png` });
  await page.locator('.place:enabled').first().click();
  await expect(page.locator('.surface .landed')).toHaveCount(0);
});
