import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { reasons, threats } from '../../src/challenges/bear-off.ts';
import { grade, type Decision } from '../../src/challenges/challenge.ts';
import { BEAR_OFF } from '../../src/challenges/games.ts';
import { dayOf } from '../../src/core/dates.ts';
import { findPlay } from '../../src/core/rules.ts';
import { decode } from '../../src/core/position.ts';
import { endpoints } from '../../src/ui/board.ts';
import { LAUNCH_NOON, playMove, round } from '../play.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const summary = (page: Page) => page.locator('.board > .sr-only');

const { launch, last } = JSON.parse(readFileSync(`public/challenges/${BEAR_OFF.type}/index.json`, 'utf8'));
const { markFor, pointsFor, totalScore } = BEAR_OFF.scoring;
const LABELS = { best: 'Best', small: 'Small mistake', blunder: 'Blunder', big: 'Big blunder' };
/** The day a round comes out, and its challenge number in the address. */
const openOn = (page: Page, n: number) => page.clock.setFixedTime(new Date(`${dayOf(n, launch)}T12:00:00`));

/** First decisions where a move gets a reason as well as its numbers, with the most to say first. */
const explained = Array.from({ length: last }, (_, i) => i + 1)
  .flatMap((n) => {
    const [decision] = round(n).decisions;
    return decision!.outcomes.map(({ position }) => ({ n, decision: decision!, position, words: reasons(grade(decision!, position, BEAR_OFF.scoring)) }));
  })
  .filter(({ words }) => words.length)
  .sort((a, b) => b.words.join(' ').length - a.words.join(' ').length);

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

test('Bear off: from the list of games to a perfect round and back @base', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('');
  await page.getByRole('link', { name: /Bear off.*Play/ }).click();
  await expect(page).toHaveTitle('Bear off | Pipped: daily backgammon');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await expect(page.getByText('Clear your checkers. Don’t get hit.')).toBeVisible();
  await expect(page.getByText('Five decisions, one best move each. Everyone gets the same positions today.')).toBeVisible();
  await button(page, 'Play challenge #1').click();
  await expect(page.getByText(/^You: \d+ checkers left$/)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('pips');
  await playRound(page, 1);
  await expect(heading(page, '100 out of 100')).toBeVisible();
  await expect(page.getByText('No mistakes')).toBeVisible();
  await expect(page.locator('.rows .row')).toHaveCount(5);
  await page.getByRole('link', { name: 'Pipped daily backgammon' }).click();
  await expect(page.getByRole('link', { name: /Bear off.*100\/100/ })).toBeVisible();
  // The other games are still to play.
  await expect(page.getByRole('link', { name: /On a roll.*Play/ })).toBeVisible();
});

test('Bear off: a new one each day, and days in a row @base', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('bear-off?c=3');
  await expect(heading(page, 'Not open yet')).toBeVisible();
  await page.goto('bear-off?c=nonsense');
  await button(page, 'Play challenge #1').click();
  await playRound(page, 1);
  await expect(heading(page, '100 out of 100')).toBeVisible();
  await expect(page.locator('.streak')).toHaveText(['No mistakes']);
  await openOn(page, 2);
  await page.goto('bear-off');
  await button(page, 'Play challenge #2').click();
  await playRound(page, 2, (d, i) => (i === 0 ? d.outcomes.length - 1 : 0));
  await expect(page.getByText('2 days')).toBeVisible();
  await expect(page.getByText('No mistakes')).toHaveCount(0);
});

test('Bear off: a bad move is explained, but only afterwards @base', async ({ page }) => {
  await page.goto('bear-off');
  await button(page, 'Play challenge #1').click();
  const [first, second] = round(1).decisions;
  // The board points out who can still hit, but not how likely it is.
  if (threats(first!.position).length) await expect(summary(page)).toContainText('Red can still hit from');
  await expect(page.locator('body')).not.toContainText(/in 36|chance|safe|risk/i);
  const worst = first!.outcomes.at(-1)!;
  const best = first!.outcomes[0]!;
  await playMove(page, first!, worst.position);
  await expect(heading(page, LABELS[markFor(best.equity - worst.equity)])).toBeVisible();
  await expect(page.getByText(`Win chance drops ${((best.win - worst.win) / 10).toFixed(1)} points`)).toBeVisible();
  for (const { risk } of [worst, best]) {
    await expect(page.locator('.risks')).toContainText(`${risk!.off} off, `);
    await expect(page.locator('.risks')).toContainText(risk!.shots ? `${risk!.shots} in 36 chance of being hit` : 'hit');
  }
  if (worst.risk!.shots) {
    const rolls = page.getByRole('img', { name: new RegExp(`^${worst.risk!.shots} of Red’s 36 rolls hit:`) });
    await expect(rolls).toBeHidden();
    await button(page, 'Show the rolls that hit').click();
    await expect(rolls).toBeVisible();
  }
  await button(page, 'Continue from the best move').click();
  await expect(page.getByText('Decision 2 of 5')).toBeVisible();
  const [high, low] = second!.dice;
  const reply = first!.reply!.steps.length ? 'played .+' : 'couldn’t move';
  await expect(page.getByText(new RegExp(`^Computer ${reply}\\. You rolled (${high}-${low}|${low}-${high})`))).toBeVisible();
});

test('Bear off: a move the numbers don’t explain gets a reason @base', async ({ page }) => {
  const { n, decision, position, words } = explained[0]!;
  await openOn(page, n);
  await page.goto('bear-off');
  await button(page, `Play challenge #${n}`).click();
  await playMove(page, decision, position);
  await expect(page.locator('.why')).toHaveText(words);
});

test('Bear off: reloading part way through, then choosing another day @base', async ({ page }) => {
  await openOn(page, 4);
  await page.goto('bear-off');
  await button(page, 'Play challenge #4').click();
  const [first] = round(4).decisions;
  await playMove(page, first!, first!.outcomes[0]!.position);
  // Closed while the feedback is showing: the answer counts.
  await page.reload();
  await button(page, 'Carry on with challenge #4').click();
  await expect(page.getByText('Decision 2 of 5')).toBeVisible();
  await page.goto('');
  await expect(page.getByRole('link', { name: /Bear off.*Carry on/ })).toBeVisible();
  await page.goto('bear-off');
  await button(page, 'All challenges').click();
  await expect(page.locator('.row')).toHaveCount(4);
  await expect(button(page, /^#4 Today.*Carry on/)).toBeVisible();
  await button(page, /^#2 /).click();
  await expect(button(page, 'Play challenge #2')).toBeVisible();
});

test('Bear off: sharing, looking back, and the list of days @base', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => ((window as any).copied = t) } });
  });
  const { decisions } = round(1);
  const { loss } = grade(decisions[1]!, decisions[1]!.outcomes.at(-1)!.position);
  const score = totalScore([0, loss, 0, 0, 0]);
  expect(pointsFor(loss)).toBeLessThan(100);
  await page.goto('bear-off');
  await button(page, 'Play challenge #1').click();
  await playRound(page, 1, (d, i) => (i === 1 ? d.outcomes.length - 1 : 0));
  await page.getByLabel('Your name, for friends').fill('Joe');
  await button(page, 'Share result').click();
  await expect(page.getByText('Copied. Paste it to a friend.')).toBeVisible();
  const lines: string[] = (await page.evaluate(() => (window as any).copied)).split('\n');
  const mark = { best: '⚪', small: '⭕', blunder: '🔴', big: '🛑' }[markFor(loss)];
  expect(lines.slice(0, 3)).toEqual(['Pipped: Bear off #1', `${score}/100`, `⚪${mark}⚪⚪⚪`]);
  expect(lines[3]).toMatch(/^http:\/\/localhost:\d+\/(pipped\/)?bear-off\?c=1#1\.1\.[0-9a-z]{10}\.Joe$/);
  await page.locator('.rows .row').nth(1).click();
  await expect(heading(page, LABELS[markFor(loss)])).toBeVisible();
  await expect(page.locator('.risks')).toBeVisible();
  await button(page, 'Back to your result').click();
  await button(page, 'All challenges').click();
  await expect(button(page, new RegExp(`^#1 Today.*${score}`))).toBeVisible();
});

test('Bear off: a friend’s link hides the score until you’ve played, and a hostile one is harmless @base', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('bear-off?c=1#1.1.0000002s00.Priya');
  await expect(page.getByText('Priya has challenged you. Play the same five decisions')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('out of 100');
  await button(page, 'Play challenge #1').click();
  await playRound(page, 1);
  await expect(heading(page, 'You pipped them!')).toBeVisible();
  await button(page, 'Your full result').click();
  await expect(heading(page, '100 out of 100')).toBeVisible();
  await page.goto('about:blank');
  await page.goto(`bear-off?c=2#1.1.0000000000.${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
  await expect(page.getByText('<img src=x onerror=a')).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
  // A broken one, and one from the trial, which had other rounds.
  for (const fragment of ['%%%', '1.0.0000002s00.Priya']) {
    await page.goto('about:blank');
    await page.goto(`bear-off?c=2#${fragment}`);
    await expect(button(page, 'Play challenge #2')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('has challenged you');
  }
});

test('Bear off: every day so far works offline after one visit @base', async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.goto('bear-off');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const saved = () => page.evaluate(async () => (await (await caches.open('pipped-challenges-v1')).keys()).filter((r) => r.url.includes('/bear-off/')).length);
  await expect.poll(saved).toBe(Math.min(last, 31) + 1); // And the index.
  await context.setOffline(true);
  await openOn(page, 8);
  await page.goto('bear-off');
  await button(page, 'Play challenge #8').click();
  await playRound(page, 8);
  await expect(heading(page, '100 out of 100')).toBeVisible();
});

/** First decisions whose best move matches. */
const firstWhere = (fits: (trails: ReturnType<typeof endpoints>['trails']) => boolean) => {
  for (let n = 1; n <= last; n++) {
    const decision = round(n).decisions[0]!;
    const { position } = decision.outcomes[0]!;
    const { trails } = endpoints(findPlay(decision.position, decision.dice, decode(position))!);
    if (fits(trails)) return { n, decision, position, trails };
  }
  throw new Error('No such round');
};
for (const [name, example] of [
  ['one die each', firstWhere((t) => t.length === 2 && t.every((x) => x.dice === 1) && t.some((x) => x.to === 'off'))],
  ['two dice', firstWhere((t) => t.some((x) => x.dice > 1))],
] as const) {
  for (const [shape, width, height] of [['upright', 390, 720], ['sideways', 844, 390]] as const) {
    test(`Bear off: moved checkers are marked at both ends, ${name}, ${shape}`, async ({ page }) => {
      const { n, decision, position, trails } = example;
      await page.setViewportSize({ width, height });
      await openOn(page, n);
      await page.goto('bear-off');
      await button(page, `Play challenge #${n}`).click();
      await playMove(page, decision, position);
      const colors = trails.map(({ dice }) => (dice === 1 ? '#ffd84d' : '#ff9ff3')).sort();
      for (const end of ['left', 'landed']) {
        const marks = page.locator(`.surface .${end}`);
        await expect(marks).toHaveCount(trails.length);
        expect(await marks.evaluateAll((all) => all.map((el) => el.getAttribute('stroke')).sort())).toEqual(colors);
      }
      await expect(page.locator('.surface rect.landed')).toHaveCount(trails.filter(({ to }) => to === 'off').length);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${shape}.png` });
    });
  }
}

for (const [name, width, height] of [['small', 360, 640], ['tall', 390, 844], ['sideways', 844, 390]] as const) {
  test(`Bear off: fits a ${name} screen @base`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const fits = async (label: string | RegExp) => {
      const box = (await button(page, label).boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    };
    // The most there is to say: a reason, as well as the rolls.
    const [most] = explained;
    const another = explained.find(({ n }) => n !== most!.n);
    for (const { n, decision, position, words } of [most!, another ?? most!]) {
      await openOn(page, n);
      await page.goto('about:blank');
      await page.goto('bear-off');
      await fits(/^(Play|Carry on with) challenge/);
      await fits('All challenges');
      await button(page, `Play challenge #${n}`).click();
      await fits('Confirm move');
      await playMove(page, decision, position);
      await expect(page.locator('.why')).toHaveText(words);
      await fits('Continue from the best move');
      const board = (await page.locator('.surface').boundingBox())!;
      expect(board.width).toBeGreaterThan(200);
      expect(board.x + board.width).toBeLessThanOrEqual(width);
    }
  });
}
