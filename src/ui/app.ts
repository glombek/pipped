import { grade, type Challenge, type Decision, type Grade } from '../challenges/challenge.ts';
import { ON_A_ROLL as GAME } from '../challenges/games.ts';
import { Loader } from '../challenges/load.ts';
import { decodeResult, shareText, type SharedResult } from '../challenges/share.ts';
import { Store, isFinished, type Saved } from '../challenges/store.ts';
import { localDay } from '../core/dates.ts';
import { notation } from '../core/notation.ts';
import { decode, type Position } from '../core/position.ts';
import type { Step } from '../core/rules.ts';
import { SCORING, isPerfect, markFor, pointsFor, totalScore } from '../core/scoring.ts';
import { Board } from './board.ts';
import { h, wait } from './dom.ts';
import * as draw from './drawings.ts';
import { Mover, endpoints, needsTray } from './mover.ts';
import { Daily } from './daily.ts';
import { homeLink, brand, button, deviceStorage, header, marksKey, percent, sharing, tapping } from './shell.ts';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const ordinals = new Intl.PluralRules('en', { type: 'ordinal' });
const ENDINGS: Record<string, string> = { one: 'st', two: 'nd', few: 'rd' };
const ordinal = (n: number) => `${n}${ENDINGS[ordinals.select(n)] ?? 'th'}`;

export class App extends Daily {
  protected readonly noun = 'challenge';

  protected store = new Store(deviceStorage(), GAME);
  protected loader: Loader;

  constructor(root: HTMLElement, base: string) {
    const loader = new Loader(base, GAME);
    super(root, base, GAME, loader);
    this.loader = loader;
  }

  protected read = decodeResult;

  protected status(number: number): Node | 'begun' | undefined {
    const saved = this.store.load(number);
    if (!saved?.losses.length) return undefined;
    return isFinished(saved) ? h('strong', {}, String(totalScore(saved.losses))) : 'begun';
  }

  #progress(losses: readonly number[], current: number): HTMLElement {
    const marks = Array.from({ length: GAME.decisions }, (_, i) =>
      i < losses.length ? draw.mark(markFor(losses[i]!)) : draw.pending(i === current),
    );
    return h('div', { class: 'progress' }, h('div', { class: 'marks' }, ...marks), h('span', {}, `Decision ${current + 1} of ${GAME.decisions}`));
  }

  // Start

  protected enter(number: number): void {
    const today = this.today;
    const saved = this.store.load(number);
    const friend = this.friend?.number === number ? this.friend.result : undefined;
    if (saved && isFinished(saved)) return friend ? this.#versus(saved, friend) : void this.#results(saved);
    const label = saved?.losses.length ? 'Carry on with' : 'Play';
    const dated = number === today ? 'Everyone gets the same positions today.' : this.dated(number);
    this.show(
      'start',
      draw.startArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, GAME.name)),
        friend
          ? h('p', { class: 'lead' }, h('strong', {}, friend.name || 'A friend'), ' has challenged you. Play the same eight decisions, then see who did better.')
          : h('p', { class: 'lead' }, `Eight decisions, one best move each. ${dated}`),
        h('div', { class: 'actions' },
          button(`${label} challenge #${number}`, () => void this.#load(number)),
          button('How it works', () => this.#help(number), 'quiet'),
          button('All challenges', () => this.history(), 'quiet')),
      ),
    );
  }

  #help(number: number): void {
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'You play White, moving from the 24 point down to 1 and then off the board. Undo as often as you like before you confirm.'),
      tapping(),
      h('p', {}, 'After each decision you see the best move, and the game carries on from there whatever you played. So everyone faces the same eight positions.'),
      marksKey(),
      h('p', { class: 'fine' }, 'Moves are judged by the wildbg engine, which plays each position out thousands of times. The rolls are picked so that every turn is a real decision, so they aren’t a fair sample of dice.'),
      h('p', { class: 'fine' }, 'Results stay on this device. Browsers can clear them, and adding Pipped to your home screen makes that less likely.'),
      button('Back', () => this.home(number)),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  // Playing

  async #load(number: number): Promise<void> {
    const screen = this.screen;
    this.busy = true; // From the tap, so nothing takes over while the challenge loads.
    try {
      const challenge = await this.loader.challenge(number);
      if (screen !== this.screen) return;
      const saved = this.store.load(number) ?? this.store.start(number, localDay());
      // Safari and others are less likely to clear storage once asked.
      void navigator.storage?.persist?.().catch(() => undefined);
      this.#play(challenge, saved);
    } catch (error) {
      if (screen === this.screen) this.problem(error, () => void this.#load(number));
    }
  }

  #play(challenge: Challenge, saved: Saved): void {
    const top = h('div', { class: 'top' });
    const panel = h('div', { class: 'below' });
    let decision!: Decision;
    let number = 0;
    const mover = new Mover((position) => answer(position));
    const { board, say } = mover;
    const screen = this.show('play', h('div', { class: 'head' }, header(GAME.name, `#${challenge.number}`), top), board.el, panel);
    const gone = () => screen !== this.screen;
    const heading = (title: string) => h('h1', {}, title);

    const ask = (note = '') => {
      number = saved.losses.length;
      decision = challenge.decisions[number]!;
      top.replaceChildren(this.#progress(saved.losses, number), h('div', { class: 'prompt' }, heading('Find White’s best move'), say));
      panel.replaceChildren(...mover.controls);
      mover.ask(decision, needsTray(decision), `${note}You rolled ${decision.dice.join('-')}.`, undefined, true);
    };

    const answer = (position: string) => {
      const graded = grade(decision, position);
      saved.choices.push(position);
      saved.losses.push(graded.loss);
      saved.rolls.push(decision.dice);
      this.store.save(saved);
      void feedback(graded);
    };

    const feedback = async (graded: Grade) => {
      mover.stop();
      const last = saved.losses.length === GAME.decisions;
      const same = graded.chosen === graded.best;
      const next = button(last ? 'See your result' : same ? 'Carry on' : 'Continue from the best move', () => {
        if (last) this.#finish(saved);
        else void reply();
      });
      const title = h('h1', { tabindex: '-1' }, same ? 'Best move' : graded.mark === 'best' ? 'As good as the best' : SCORING.marks[graded.mark].label);
      top.replaceChildren(this.#progress(saved.losses, number));
      panel.replaceChildren(...this.#verdict(graded, decision.outcomes.length, title), next);
      title.focus({ preventScroll: true });
      board.choose({ actions: new Map() });
      board.dice(decision.dice);
      if (!same) {
        await wait(700);
        if (gone() || number !== saved.losses.length - 1) return;
        await board.morph(decision.position);
        if (gone() || number !== saved.losses.length - 1) return;
        await board.play(graded.bestSteps);
      }
      if (gone() || replying) return;
      board.choose({ actions: new Map(), ...endpoints(graded.bestSteps) });
    };

    let replying = false;
    const reply = async () => {
      if (replying) return;
      replying = true;
      const { reply: answer, outcomes } = decision;
      const best = decode(outcomes[0]!.position);
      board.set(best, needsTray(decision));
      board.choose({ actions: new Map() });
      const { dice, steps, position } = answer!;
      const title = heading('Computer rolls');
      say.textContent = '';
      top.replaceChildren(this.#progress(saved.losses, number + 1), h('div', { class: 'prompt' }, title, say));
      mover.stop(best);
      panel.replaceChildren(...mover.controls);
      await board.roll(dice, -1);
      if (gone()) return;
      title.textContent = `Computer rolls ${dice.join('-')}`;
      await wait(700);
      if (gone()) return;
      await board.play(steps, -1);
      await wait(350);
      if (gone()) return;
      const following = challenge.decisions[number + 1]!;
      board.set(position, needsTray(following));
      replying = false;
      ask(steps.length > 0 ? `Computer played ${notation(steps)}. ` : 'Computer couldn’t move. ');
    };

    const first = challenge.decisions[saved.losses.length]!;
    board.set(first.position, needsTray(first));
    ask();
  }

  #verdict(graded: Grade, moves: number, title: HTMLElement): HTMLElement[] {
    const { chosen, best, mark, rank } = graded;
    const drop = best.win - chosen.win;
    const detail =
      chosen === best
        ? `${percent(best.win)} chance of winning`
        : mark !== 'best' && drop < 5
          ? 'Wins about as often, but for fewer points'
          : drop > 0
            ? `Win chance drops ${(drop / 10).toFixed(1)} points`
            : 'Too close to call';
    const ranked = rank > 1 && `Ranked ${ordinal(rank)} of ${moves} moves`;
    const bar = (label: string, steps: Step[], win: number, kind: string) => {
      const fill = h('div', { class: `fill ${kind}` });
      fill.style.width = percent(win);
      return h('div', {}, h('p', { class: 'bar-label' }, h('span', {}, `${label} `, h('strong', {}, notation(steps))), h('strong', {}, percent(win))), h('div', { class: 'bar' }, fill));
    };
    return [
      h('div', { class: 'verdict' }, draw.mark(mark), h('div', {}, title, h('p', {}, detail), ranked && h('p', {}, ranked))),
      h('div', { class: 'bars' },
        chosen !== best && bar('You played', graded.chosenSteps, chosen.win, mark),
        bar(chosen === best ? 'You played' : 'Best was', graded.bestSteps, best.win, 'best')),
    ];
  }

  // Afterwards

  #finish(saved: Saved): void {
    const friend = this.friend;
    if (friend?.number === saved.number) this.#versus(saved, friend.result);
    else this.#results(saved);
  }

  #results(saved: Saved, plain = false): void {
    const score = totalScore(saved.losses);
    const days = this.store.streak(this.today, this.index.launch);
    const streak = days > 1 && h('p', { class: 'streak' }, `${days} days`, h('br'), 'in a row');
    if (isPerfect(saved.losses) && !plain) {
      this.show(
        'perfect',
        draw.perfectArt(),
        h('div', { class: 'panel' },
          h('div', {}, brand(), h('h1', {}, 'You’re on a roll!'), h('p', { class: 'lead' }, `Eight out of eight, no mistakes on #${saved.number}.`)),
          h('div', {},
            h('div', { class: 'total' }, h('p', { class: 'score' }, h('strong', {}, '100'), h('span', {}, '/100')), streak),
            h('div', { class: 'marks wide' }, ...saved.losses.map(() => draw.mark('best')))),
          this.#sharing(saved, 'Share result'),
          button('Review your moves', () => this.#results(saved, true), 'quiet')),
      );
      return;
    }
    const rows = saved.losses.map((loss, i) =>
      h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => void this.#review(saved, i) },
        h('span', { class: 'n' }, String(i + 1)), draw.mark(markFor(loss)), h('span', { class: 'when' }, SCORING.marks[markFor(loss)].label), draw.smallDice(saved.rolls[i]!), h('strong', {}, String(pointsFor(loss))))));
    this.show(
      'results',
      header(GAME.name, `#${saved.number}`),
      h('div', { class: 'total' }, h('h1', { class: 'score', 'aria-label': `${score} out of 100` }, h('strong', {}, String(score)), h('span', {}, '/100')), streak),
      h('ol', { class: 'rows' }, ...rows),
      h('p', { class: 'fine' }, 'Tap a decision to look at it again.'),
      this.#sharing(saved, 'Share result'),
      button('What the marks mean', () => this.#help(saved.number), 'quiet'),
      button('All challenges', () => this.history(), 'quiet'),
      homeLink(),
    );
  }

  #sharing = (saved: Saved, text: string) =>
    sharing(this.store, text, (name) => shareText(saved.number, { losses: saved.losses, name }, this.page));

  #versus(saved: Saved, friend: SharedResult): void {
    const mine = totalScore(saved.losses);
    const theirs = totalScore(friend.losses);
    const who = friend.name || 'Your friend';
    const gap = plural(Math.abs(mine - theirs), 'point');
    const at = `${GAME.name}\u00a0#${saved.number}`;
    const [title, detail] =
      theirs > mine
        ? ['You’ve been pipped!', `${who} beat you by ${gap} at ${at}.`]
        : theirs < mine
          ? ['You pipped them!', `You beat ${friend.name || 'your friend'} by ${gap} at ${at}.`]
          : ['Neck and neck', `You and ${friend.name || 'your friend'} both scored ${mine} at ${at}.`];
    const row = (name: string, losses: readonly number[]) =>
      h('div', { class: 'player' }, h('p', {}, h('span', {}, name), h('strong', {}, String(totalScore(losses)))),
        h('div', { class: 'marks wide' }, ...losses.map((l) => draw.mark(markFor(l)))));
    this.show(
      'versus',
      draw.pippedArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, title!), h('p', { class: 'lead' }, detail!)),
        row(who, friend.losses),
        row('You', saved.losses),
        this.#sharing(saved, 'Send yours back'),
        button('Your full result', () => {
          this.friend = undefined;
          this.#results(saved);
        }, 'quiet')),
    );
  }

  async #review(saved: Saved, i: number): Promise<void> {
    const screen = this.screen;
    let challenge: Challenge;
    try {
      challenge = await this.loader.challenge(saved.number);
    } catch (error) {
      if (screen === this.screen) this.problem(error, () => void this.#review(saved, i));
      return;
    }
    if (screen !== this.screen) return;
    const decision = challenge.decisions[i]!;
    const graded = grade(decision, saved.choices[i]!);
    const board = new Board(() => undefined);
    const same = graded.chosen === graded.best;
    const views: [string, Position, Step[]][] = [
      ['Before', decision.position, []],
      ['Your move', decode(graded.chosen.position), graded.chosenSteps],
    ];
    if (!same) views.push(['Best move', decode(graded.best.position), graded.bestSteps]);
    const tabs = views.map(([label], v) => h('button', { type: 'button', onclick: () => look(v) }, label));
    const look = (v: number) => {
      const [, position, steps] = views[v]!;
      tabs.forEach((t, j) => t.setAttribute('aria-pressed', String(j === v)));
      board.choose({ actions: new Map() });
      void board.morph(position).then(() => {
        if (tabs[v]!.getAttribute('aria-pressed') === 'true') board.choose({ actions: new Map(), ...endpoints(steps) });
      });
    };
    const go = (to: number) => () => void this.#review(saved, to);
    const previous = button('Previous', go(i - 1), 'second');
    const following = button('Next', go(i + 1), 'second');
    previous.disabled = i === 0;
    following.disabled = i === GAME.decisions - 1;
    board.set(decision.position, needsTray(decision));
    board.dice(decision.dice);
    this.show(
      'review',
      h('div', { class: 'head' }, header(GAME.name, `#${saved.number}`), h('div', { class: 'top' }, this.#progress(saved.losses, i))),
      board.el,
      h('div', { class: 'below' },
        h('div', { class: 'tabs', role: 'group', 'aria-label': 'Show on the board' }, ...tabs),
        ...this.#verdict(graded, decision.outcomes.length, h('h1', {}, SCORING.marks[graded.mark].label)),
        h('div', { class: 'pair' }, previous, following),
        button('Back to your result', () => this.#results(saved, true), 'quiet')),
    );
    look(views.length - 1);
  }
}
