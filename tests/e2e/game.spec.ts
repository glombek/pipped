import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { encode } from '../../src/core/position.ts';
import { Turn } from '../../src/core/rules.ts';
import { FILE, Judge } from '../../src/engine/net.ts';
import { choose } from '../../src/engine/player.ts';
import { START, outcome, position, sideAt, type Match } from '../../src/game/match.ts';
import { LAUNCH_NOON, ROOT, playMove } from '../play.ts';

const judge = new Judge(new Uint8Array(readFileSync(`public/${FILE}`)).buffer);
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const saved = (page: Page, key: string): Promise<Match> => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);
const DAILY = 'pipped:preloaded-dice:1';
const FREE = 'pipped:free-play:current';

/** Waits for White's turn and plays it well, `turns` times or to the end. */
async function playOn(page: Page, key: string, turns = Infinity): Promise<Match> {
  for (let i = 0; ; ) {
    const over = page.getByRole('heading', { name: / won/ });
    await expect(over.or(page.getByRole('heading', { name: 'Your turn' })).first()).toBeVisible();
    const match = await saved(page, key);
    if (outcome(position(match))) return match;
    if (match.rolls.length === match.ends.length || sideAt(match, match.ends.length) !== 1) continue;
    if (i++ === turns) return match;
    const at = position(match);
    const dice = match.rolls.at(-1)!;
    const end = encode([...choose(judge, Int8Array.from(at), dice, 'hard', 0)]);
    if (end === encode(at)) await button(page, 'Carry on').click();
    else await playMove(page, { position: at, dice }, end);
    await expect.poll(async () => (await saved(page, key)).ends.length).toBeGreaterThan(match.ends.length);
  }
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

test('a whole game of Preloaded dice, closed part way, then shared @base', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => ((window as any).copied = t) } });
  });
  await page.goto('');
  await page.getByRole('link', { name: /Preloaded dice.*Play/ }).click();
  await button(page, 'Play game #1').click();
  const before = await playOn(page, DAILY, 3);
  await page.reload();
  await button(page, 'Carry on with game #1').click();
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
  // Nothing was replayed or rolled again.
  expect(await saved(page, DAILY)).toEqual(before);
  const match = await playOn(page, DAILY);
  await expect(page.getByText(/^By \d+ pips?\./)).toBeVisible();
  await button(page, 'Share result').click();
  await expect(page.getByText('Copied. Paste it to a friend.')).toBeVisible();
  const words: string = await page.evaluate(() => (window as any).copied);
  expect(words).toMatch(/^Pipped: Preloaded dice #1\n(Won|Lost).* by \d+ pips?\n(⚪|🔴)+\nhttp:.*\/preloaded-dice\?c=1#1\.1\.\w{6}\.$/u);
  await page.getByText('Every roll and move').click();
  await expect(page.locator('.record li')).toHaveCount(match.ends.length);
  // Sent to themselves, it's a draw.
  await page.goto('');
  await expect(page.getByRole('link', { name: /Preloaded dice.*(Won|Lost)/ })).toBeVisible();
  await page.goto(words.split('\n')[3]!);
  await expect(page.getByRole('heading', { name: 'Neck and neck' })).toBeVisible();
});

test('everyone gets the same rolls, whatever they play', async ({ page, browser }) => {
  const other = await browser.newPage({ reducedMotion: 'reduce' });
  await other.clock.install({ time: new Date(LAUNCH_NOON) });
  const games: Match[] = [];
  for (const [one, best] of [[page, true], [other, false]] as const) {
    await one.goto(new URL('preloaded-dice', ROOT).href);
    await button(one, 'Play game #1').click();
    for (let i = 0; i < 3; i++) {
      if (best) await playOn(one, DAILY, 1);
      else {
        await expect(one.getByRole('heading', { name: 'Your turn' })).toBeVisible();
        const match = await saved(one, DAILY);
        const at = position(match);
        const dice = match.rolls.at(-1)!;
        await playMove(one, { position: at, dice }, [...new Turn(at, dice).results().keys()].at(-1)!);
        await expect.poll(async () => (await saved(one, DAILY)).rolls.length).toBe(match.rolls.length + 2);
      }
    }
    games.push(await saved(one, DAILY));
  }
  await other.close();
  const shared = Math.min(...games.map((g) => g.rolls.length));
  expect(shared).toBeGreaterThan(5);
  expect(games[0]!.rolls.slice(0, shared)).toEqual(games[1]!.rolls.slice(0, shared));
  expect(games[0]!.ends).not.toEqual(games[1]!.ends);
});

test('free play offline, at another level', async ({ page, context }) => {
  await page.goto('');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('pipped-engine-v1')).keys()).length)).toBe(1);
  await context.setOffline(true);
  await page.getByRole('link', { name: /Free play.*Play/ }).click();
  await button(page, 'Hard').click();
  await expect(page.getByText('No games finished on Hard yet.')).toBeVisible();
  await button(page, 'Play').click();
  const match = await playOn(page, FREE, 2);
  expect(match.level).toBe('hard');
  await page.getByRole('link', { name: 'Pipped daily backgammon' }).click();
  await page.getByRole('link', { name: /Free play.*Carry on/ }).click();
  await button(page, 'Carry on with your Hard game').click();
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
  expect(await saved(page, FREE)).toEqual(match);
});

const ending = (at: string, rolls: [number, number][]) => ({ schema: 1, level: 'easy', startedOn: '2026-12-24', rolls, ends: [START, at] });

test('bearing off the last checker wins, and is counted once', async ({ page }) => {
  await page.goto('free-play');
  await page.evaluate(([k, m]) => localStorage.setItem(k!, m!), [FREE, JSON.stringify(ending('.a...................O....', [[6, 1], [2, 1], [6, 5]]))]);
  await page.reload();
  await button(page, 'Carry on with your Easy game').click();
  await playOn(page, FREE);
  await expect(page.getByRole('heading', { name: 'You won a gammon!' })).toBeVisible();
  await expect(page.getByText('You’ve won 1 of 1 on Easy.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('No games finished on Medium yet.')).toBeVisible();
  await button(page, 'Easy').click();
  await expect(page.getByText('You’ve won 1 of 1 on Easy.')).toBeVisible();
  await expect(button(page, 'Play')).toBeVisible();
});

test('says so when there is no move', async ({ page }) => {
  await page.goto('free-play');
  // White is on the bar against a closed board.
  await page.evaluate(([k, m]) => localStorage.setItem(k!, m!), [FREE, JSON.stringify(ending('.n.................BBBBBBa', [[6, 1], [2, 1], [6, 5]]))]);
  await page.reload();
  await button(page, 'Carry on with your Easy game').click();
  await expect(page.getByText('You rolled 6-5, but can’t move.')).toBeVisible();
  await button(page, 'Carry on').click();
  await expect.poll(async () => (await saved(page, FREE)).ends.length).toBeGreaterThanOrEqual(3);
});

for (const [name, width, height] of [['small', 360, 640], ['tiny', 320, 568], ['sideways', 740, 360]] as const) {
  test(`a game fits a ${name} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('free-play');
    await button(page, 'Play').click();
    await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
    const box = (await button(page, 'Confirm move').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    if (width > height) {
      const board = (await page.locator('.surface').boundingBox())!;
      expect(board.width).toBeGreaterThan(width * 0.75);
      expect(board.height).toBeGreaterThan(height * 0.93);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

/** Opens a game at White's turn, with the given position and roll. */
async function turnAt(page: Page, at: string, roll: [number, number]): Promise<void> {
  await page.addInitScript(([k, m]) => localStorage.setItem(k!, m!), [FREE, JSON.stringify(ending(at, [[6, 1], [2, 1], roll]))]);
  await page.goto('free-play');
  await button(page, 'Carry on with your Easy game').click();
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
}

test('shows how many dice each move takes, and leaves a blot in view', async ({ page }) => {
  await turnAt(page, '.B...Ad.....De...C.C....b.', [5, 3]);
  await page.locator('[data-place="13"]').click();
  await expect(page.locator('[data-place="10"]')).toHaveAccessibleName('Point 10, empty. Move here');
  await expect(page.locator('[data-place="8"]')).toHaveAccessibleName('Point 8, empty. Move here');
  await expect(page.locator('[data-place="5"]')).toHaveAccessibleName('Point 5, 1 red. Move here, using 2 dice');
  // See-through, so the checker shows.
  await expect(page.locator('.surface circle[stroke="#ff9ff3"][fill-opacity="0"]')).toHaveCount(1);
});

test('rings the checkers that can move, and counts down a double', async ({ page }) => {
  // With 5-5, only the 13 and 8 points can move.
  await turnAt(page, START, [5, 5]);
  const rings = page.locator('.surface circle[stroke="#3aa0ff"]');
  const dice = page.locator('.surface text.double');
  await expect(rings).toHaveCount(2);
  await expect(dice).toHaveText('Double: play it 4 times');
  await page.locator('[data-place="13"]').click();
  await expect(rings).toHaveCount(0);
  await page.locator('[data-place="8"]').click();
  await expect(dice).toHaveText('Double: 3 moves left');
  await expect(page.locator('.surface .ghost')).toHaveCount(2);
  await expect(page.getByText('13/8 played. Three moves left.')).toBeVisible();
});

test('the dice tumble before anything can be tapped', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await turnAt(page, START, [6, 4]);
  await expect(page.locator('.say')).toHaveClass(/waiting/);
  await expect(page.locator('[data-place="24"]')).toBeDisabled();
  await expect(page.locator('[data-place="24"]')).toBeEnabled();
  await expect(page.locator('.say')).not.toHaveClass(/waiting/);
});

for (const [width, height] of [[390, 780], [360, 640]] as const) {
  test(`trays don't make the board narrower at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await turnAt(page, '.cccbbb............CCCBBB.', [6, 5]);
    await expect(page.locator('[data-place="off"]')).toBeVisible();
    expect((await page.locator('.surface').boundingBox())!.width).toBe(width - 32);
    await page.locator('[data-place="6"]').click();
    await page.locator('[data-place="off"]').click();
    await expect(page.getByText(/^6\/off/)).toBeVisible();
  });
}

test('tapping twice never asks to zoom', async ({ page }) => {
  await turnAt(page, START, [6, 4]);
  const zooming = await page.evaluate(() => [...document.querySelectorAll('body, body *')].filter((el) => getComputedStyle(el).touchAction !== 'manipulation').length);
  expect(zooming).toBe(0);
});

test('a tap on a checker vibrates', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).buzzes = 0;
    navigator.vibrate = () => Boolean(++(window as any).buzzes);
  });
  await turnAt(page, START, [6, 4]);
  await page.locator('[data-place="24"]').click();
  expect(await page.evaluate(() => (window as any).buzzes)).toBe(1);
});

test('on an iPhone, the finger lands on a real switch', async ({ page }) => {
  // Only Safari has switches, so this stands in for one. The tick itself needs a real phone.
  await page.addInitScript(() => {
    Object.defineProperty(HTMLInputElement.prototype, 'switch', { value: true });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
  });
  await turnAt(page, START, [6, 4]);
  const tap = async (place: number) => {
    const box = (await page.locator(`[data-place="${place}"]`).boundingBox())!;
    const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
    expect(await page.evaluate(([x, y]) => (document.elementFromPoint(x!, y!) as HTMLInputElement).type, at)).toBe('checkbox');
    await page.mouse.click(...at);
  };
  await tap(24);
  await expect(page.locator('[data-place="24"]')).toHaveAccessibleName(/Selected$/);
  await tap(14);
  await expect(button(page, 'Confirm move')).toBeEnabled();
  await expect(page.getByText(/^24\/14/)).toBeVisible();
  // The keyboard still uses the ordinary buttons.
  await button(page, 'Undo').click();
  await expect(page.locator('[data-place="13"]')).toBeEnabled();
  await page.locator('[data-place="13"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-place="13"]')).toHaveAccessibleName(/Selected$/);
});

test('the keyboard stays where it was put while a checker slides back', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await turnAt(page, START, [6, 4]);
  await page.locator('[data-place="24"]').click();
  await page.locator('[data-place="14"]').click();
  await expect(button(page, 'Confirm move')).toBeEnabled();
  await button(page, 'Undo').click();
  await page.locator('[data-place="13"]').focus();
  // The blue rings come back when the slide ends.
  await expect(page.locator('.surface circle[stroke="#3aa0ff"]').first()).toBeAttached();
  await expect(page.locator('[data-place="13"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-place="13"]')).toHaveAccessibleName(/Selected$/);
});

test('some days the computer is easier or harder', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const [day, number, level] of [['2026-12-24', 1, 'Medium'], ['2026-12-29', 6, 'Easy'], ['2027-01-10', 18, 'Hard']] as const) {
    await page.clock.setFixedTime(new Date(`${day}T12:00:00`));
    await page.goto('preloaded-dice');
    await page.reload();
    await expect(page.getByText(`Computer: ${level}`)).toBeVisible();
    await button(page, `Play game #${number}`).click();
    await expect(page.getByText(`#${number} · ${level}`)).toBeVisible();
    await expect.poll(async () => (await saved(page, `pipped:preloaded-dice:${number}`)).level).toBe(level.toLowerCase());
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('the header leads home from every screen', async ({ page }) => {
  const home = page.getByRole('link', { name: 'Pipped daily backgammon' });
  for (const path of ['on-a-roll', 'blot', 'bear-off', 'preloaded-dice', 'free-play']) {
    await page.goto(path);
    for (const open of [undefined, 'How it works', /^All /] as const) {
      if (open && !(await button(page, open).count())) continue;
      if (open) await button(page, open).click();
      await expect(home).toHaveAttribute('href', './');
      await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
      if (open) await page.goto(path);
    }
  }
  await home.click();
  await expect(page.getByRole('heading', { name: 'Mini games' })).toBeVisible();
});

test('quick taps in one place are held back from zooming, but still count', async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce', baseURL: ROOT });
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
  await turnAt(page, START, [6, 4]);
  await page.evaluate(() => {
    (window as any).held = [];
    addEventListener('touchend', (e) => (window as any).held.push(e.defaultPrevented));
  });
  const place = page.locator('[data-place="24"]');
  const box = (await place.boundingBox())!;
  const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + 60);
  await tap();
  await expect(place).toHaveAccessibleName(/Selected$/);
  await tap();
  await expect(place).toHaveAccessibleName(/Select$/);
  expect(await page.evaluate(() => (window as any).held)).toEqual([true, true]);
  await page.close();
});

test('the finished board keeps its full width', async ({ page }) => {
  await turnAt(page, '.a...................O....', [6, 5]);
  await playOn(page, FREE);
  await expect(page.getByRole('heading', { name: 'You won a gammon!' })).toBeVisible();
  expect((await page.locator('.surface').boundingBox())!.width).toBeGreaterThanOrEqual((await page.locator('.board').boundingBox())!.width - 1);
});

test('turning the phone mid-move keeps the move, and bearing off works sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await turnAt(page, '.cccbbb............CCCBBB.', [6, 5]);
  await page.locator('[data-place="6"]').click();
  await page.setViewportSize({ width: 640, height: 320 });
  await expect(page.locator('[data-place="6"]')).toHaveAccessibleName(/Selected$/);
  await page.locator('[data-place="off"]').click();
  await expect(page.getByText(/^6\/off/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
});

test('two fingers can still pinch', async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce', baseURL: ROOT });
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
  await turnAt(page, START, [6, 4]);
  await page.evaluate(() => {
    (window as any).held = [];
    for (const type of ['touchstart', 'touchmove', 'touchend']) addEventListener(type, (e) => (window as any).held.push(e.defaultPrevented));
  });
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  for (let i = 0; i < 2; i++) {
    await send('touchStart', [{ x: 150, y: 300 }, { x: 170, y: 300 }]);
    await send('touchMove', [{ x: 120, y: 300 }, { x: 200, y: 300 }]);
    await send('touchEnd', []);
  }
  const held: boolean[] = await page.evaluate(() => (window as any).held);
  expect(held.length).toBeGreaterThan(3);
  expect(held).not.toContain(true);
  await page.close();
});

test('presses count while checkers are still sliding', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await turnAt(page, START, [6, 4]);
  await expect(page.locator('[data-place="24"]')).toBeEnabled();
  // Straight after one another in the page itself, so nothing waits for the slide.
  const press = (...what: (string | number)[]) =>
    page.evaluate((all) => {
      for (const one of all) {
        const el = typeof one === 'number' ? document.querySelector<HTMLElement>(`[data-place="${one}"]`) : [...document.querySelectorAll('button')].find((b) => b.textContent === one);
        el!.click();
      }
    }, what);
  await press(24, 14, 'Undo', 'Undo');
  await expect(page.getByText('You rolled 6-4.')).toBeVisible();
  await press(24, 18, 13, 9);
  await expect(page.getByText(/^24\/18, 13\/9\. Confirm/)).toBeVisible();
  await press('Undo', 'Undo', 24, 14, 'Confirm move');
  await expect.poll(async () => (await saved(page, FREE)).ends[2]).toBe('.B....e.c...Ee...C.E....b.'.replace('e...C.E....b', 'ea..C.E....a'));
});

test('on an iPhone, a finger that slips a little still counts', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLInputElement.prototype, 'switch', { value: true });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
  });
  await turnAt(page, START, [6, 4]);
  // Safari's switches take a small slide as a drag, and then never say they changed.
  await page.evaluate(() => document.querySelectorAll('.tick').forEach((el) => el.addEventListener('click', (e) => e.preventDefault())));
  const place = page.locator('[data-place="24"]');
  const box = (await place.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + 60];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 6, y + 6);
  await page.mouse.up();
  await expect(place).toHaveAccessibleName(/Selected$/);
  await page.waitForTimeout(200);
  await expect(place).toHaveAccessibleName(/Selected$/);
});

test('says so while the computer player is loading', async ({ browser }) => {
  // Without the service worker, so the slow download is the one that counts.
  const page = await browser.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce', baseURL: ROOT });
  let send!: () => void;
  const held = new Promise<void>((done) => (send = done));
  await page.route('**/engine/*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('free-play');
  await button(page, 'Play').click();
  await expect(page.getByText('Getting the computer player ready.')).toBeVisible();
  send();
  await expect(page.getByRole('heading', { name: /turn$/ })).toBeVisible();
  await page.close();
});

test('a lit Confirm always takes the press, once, even if the finger slips', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce', baseURL: ROOT });
  await page.clock.install({ time: new Date(LAUNCH_NOON) });
  await turnAt(page, START, [6, 4]);
  const cdp = await page.context().newCDPSession(page);
  const confirm = button(page, 'Confirm move');
  const touch = async (slip: number) => {
    const box = (await confirm.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    if (slip) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + slip, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await page.evaluate(() => {
    (window as any).presses = 0;
    document.addEventListener('click', (e) => (e.target as Element).closest('button')?.textContent === 'Confirm move' && (window as any).presses++);
  });
  await page.locator('[data-place="24"]').tap();
  await page.locator('[data-place="14"]').tap();
  await expect(confirm).toBeEnabled();
  // Sliding right off the button still changes your mind.
  await touch(150);
  await page.waitForTimeout(400);
  await expect(confirm).toBeEnabled();
  await touch(20);
  await expect.poll(async () => (await saved(page, FREE)).ends.length).toBeGreaterThan(2);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).presses)).toBe(1);
  await page.close();
});

test('both dice in one tap, even when that hits on the way', async ({ page }) => {
  await turnAt(page, '......b.A.b........GG.....', [2, 1]);
  await page.locator('[data-place="10"]').click();
  await expect(page.locator('[data-place="7"]')).toHaveAccessibleName(/using 2 dice$/);
  await page.locator('[data-place="7"]').click();
  await expect(page.getByText('10/8*, 8/7. Confirm when you’re happy.')).toBeVisible();
  await button(page, 'Undo').click();
  await expect(page.locator('[data-place="8"]')).toHaveAccessibleName(/1 white|1 red/);
});
