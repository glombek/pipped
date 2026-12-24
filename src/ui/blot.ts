import { decodeTries, headline, isOver, isSolved, rating, shareTries } from '../challenges/blot.ts';
import { grade, type Challenge, type Grade } from '../challenges/challenge.ts';
import { BLOT as GAME } from '../challenges/games.ts';
import { Loader, type Index } from '../challenges/load.ts';
import { linkedNumber, type SharedResult } from '../challenges/share.ts';
import { Store, type Saved } from '../challenges/store.ts';
import { localDay } from '../core/dates.ts';
import { notation } from '../core/notation.ts';
import { decode } from '../core/position.ts';
import { SCORING, markFor } from '../core/scoring.ts';
import { Board } from './board.ts';
import { h, wait } from './dom.ts';
import * as draw from './drawings.ts';
import { Mover, endpoints, needsTray } from './mover.ts';
import { Shell, brand, button, deviceStorage, header, marksKey, percent, sharing } from './shell.ts';

const WORDS = ['No', 'One', 'Two', 'Three'];

/** One position and three tries. This is the trial, with every puzzle open from the start. */
export class Blot extends Shell {
  #page: string;
  #store: Store;
  #loader: Loader;
  #index!: Index;
  #friend: { number: number; result: SharedResult } | undefined;

  constructor(root: HTMLElement, base: string) {
    super(root);
    this.#page = new URL(`${base}blot`, location.href).href;
    this.#store = new Store(deviceStorage(), GAME);
    this.#loader = new Loader(base, GAME);
  }

  async start(): Promise<void> {
    try {
      this.#index = await this.#loader.index();
    } catch (error) {
      return this.#problem(error, () => void this.start());
    }
    void this.#loader.keepAhead(1, this.#index.last);
    this.#open();
    addEventListener('hashchange', () => this.#open());
  }

  #losses = (number: number): number[] => this.#store.load(number)?.losses ?? [];

  /** The next puzzle not finished yet, starting after `number` and coming round again. */
  #next(number = 0): number | undefined {
    const { last } = this.#index;
    return Array.from({ length: last }, (_, i) => ((number + i) % last) + 1).find((n) => !isOver(this.#losses(n)));
  }

  #open(): void {
    const linked = linkedNumber(location.search);
    const result = linked === undefined ? undefined : decodeTries(location.hash);
    this.#friend = linked !== undefined && result ? { number: linked, result } : undefined;
    const number = linked ?? this.#next();
    if (number === undefined) this.#list();
    else this.#home(number);
  }

  #home(number: number): void {
    if (number > this.#index.last) {
      this.show('message', brand(), h('h1', {}, 'No such puzzle'), h('p', {}, `The trial has ${this.#index.last} puzzles.`), button('All puzzles', () => this.#list()));
      return;
    }
    const saved = this.#store.load(number);
    if (saved && isOver(saved.losses)) return this.#finish(saved);
    const friend = this.#friend?.number === number ? this.#friend.result : undefined;
    this.show(
      'start',
      draw.blotArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, GAME.name)),
        friend
          ? h('p', { class: 'lead' }, h('strong', {}, friend.name || 'A friend'), ' has challenged you. Three tries to find the best move, then see who did better.')
          : h('p', { class: 'lead' }, `One position. Three tries to find the best move. This is a trial, so all ${this.#index.last} puzzles are open now.`),
        h('div', { class: 'actions' },
          button(`${saved?.losses.length ? 'Carry on with' : 'Play'} puzzle #${number}`, () => void this.#load(number)),
          button('How it works', () => this.#help(number), 'quiet'),
          button('All puzzles', () => this.#list(), 'quiet'))),
    );
  }

  #help(number: number): void {
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'A blot is a checker on its own, where it can be hit. Should you hit theirs, save yours, or leave one out on purpose? Find White’s best move.'),
      h('p', {}, 'You get three tries. After a wrong one you see how much it would cost, but not why, and the board goes back to where it was. The fewer tries, the better.'),
      marksKey(),
      h('p', { class: 'fine' }, 'Each puzzle comes from a game played by the wildbg engine, and is chosen because the move that looks natural is a blunder. The best move is always clearly better than the rest.'),
      button('Back', () => this.#home(number)),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  /** The shared link has done its job. Reloading should give the next puzzle. */
  #leaveLink(): void {
    this.#friend = undefined;
    if (location.search || location.hash) history.replaceState(null, '', location.pathname);
  }

  #list(): void {
    this.#leaveLink();
    const rows = Array.from({ length: this.#index.last }, (_, i) => {
      const losses = this.#losses(i + 1);
      return h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => this.#home(i + 1) },
        h('span', { class: 'when' }, h('strong', {}, `#${i + 1}`)),
        h('span', { class: 'marks' }, ...losses.map((l) => draw.mark(markFor(l)))),
        !isOver(losses) && h('strong', {}, losses.length ? 'Carry on' : 'Play')));
    });
    const next = this.#next();
    this.show(
      'text',
      brand(),
      h('h1', {}, 'All puzzles'),
      h('ul', { class: 'rows' }, ...rows),
      next === undefined ? h('p', {}, 'That’s all of them.') : button(`Play puzzle #${next}`, () => void this.#load(next)),
    );
  }

  async #load(number: number): Promise<void> {
    const puzzle = await this.#puzzle(number, () => void this.#load(number));
    if (!puzzle) return;
    void navigator.storage?.persist?.().catch(() => undefined);
    this.#play(puzzle, this.#store.load(number) ?? this.#store.start(number, localDay()));
  }

  /** Undefined if it couldn't be loaded, or the player has moved on. */
  async #puzzle(number: number, retry: () => void): Promise<Challenge | undefined> {
    const { screen } = this;
    this.busy = true;
    try {
      const puzzle = await this.#loader.challenge(number);
      return screen === this.screen ? puzzle : undefined;
    } catch (error) {
      if (screen === this.screen) this.#problem(error, retry);
      return undefined;
    }
  }

  #tries(losses: readonly number[], playing: boolean): HTMLElement {
    const marks = Array.from({ length: GAME.answers }, (_, i) =>
      i < losses.length ? draw.mark(markFor(losses[i]!)) : draw.pending(playing && i === losses.length));
    return h('div', { class: 'progress' }, h('div', { class: 'marks tries' }, ...marks), h('span', {}, playing ? `Try ${losses.length + 1} of ${GAME.answers}` : `${losses.length} ${losses.length === 1 ? 'try' : 'tries'} used`));
  }

  #play(puzzle: Challenge, saved: Saved): void {
    const decision = puzzle.decisions[0]!;
    const top = h('div', { class: 'top' });
    const panel = h('div', { class: 'below' });
    const mover = new Mover((position) => answer(position));
    const { board } = mover;
    this.show('play', h('div', { class: 'head' }, header(GAME, puzzle.number), top), board.el, panel);

    const frame = () => {
      top.replaceChildren(
        this.#tries(saved.losses, true),
        h('div', { class: 'prompt' }, h('h1', { tabindex: '-1' }, `White to play ${decision.dice.join('-')}`), mover.say));
      panel.replaceChildren(...mover.controls);
    };

    const ask = () => {
      mover.ask(decision, 'Tap a checker, then where it should go.', (position) =>
        saved.choices.includes(position) ? 'You’ve tried that one.' : undefined);
    };

    const answer = (position: string) => {
      const graded = grade(decision, position);
      saved.choices.push(position);
      saved.losses.push(graded.loss);
      saved.rolls.push(decision.dice);
      this.#store.save(saved);
      mover.stop();
      if (isOver(saved.losses)) this.#finish(saved);
      else missed(graded);
    };

    const missed = (graded: Grade) => {
      const left = GAME.answers - saved.losses.length;
      const title = h('h1', { tabindex: '-1' }, SCORING.marks[graded.mark].label);
      top.replaceChildren(this.#tries(saved.losses, false));
      panel.replaceChildren(
        h('div', { class: 'verdict' }, draw.mark(graded.mark), h('div', {}, title, h('p', {}, `${notation(graded.chosenSteps)} isn’t it.`))),
        h('p', {}, `${WORDS[left]} ${left === 1 ? 'try' : 'tries'} left. The board goes back to where it was.`),
        button('Try again', () => void again()));
      title.focus({ preventScroll: true });
      board.choose({ actions: new Map(), ...endpoints(graded.chosenSteps) });
      board.dice(decision.dice);
    };

    const again = async () => {
      const { screen } = this;
      board.choose({ actions: new Map() });
      frame();
      mover.stop(decision.position);
      mover.say.textContent = '';
      top.querySelector('h1')?.focus({ preventScroll: true });
      await board.morph(decision.position);
      if (screen === this.screen) ask();
    };

    frame();
    ask();
  }

  #finish(saved: Saved): void {
    const friend = this.#friend;
    if (friend?.number === saved.number) this.#versus(saved, friend.result);
    else void this.#result(saved);
  }

  async #result(saved: Saved): Promise<void> {
    const puzzle = await this.#puzzle(saved.number, () => void this.#result(saved));
    if (!puzzle) return;
    const decision = puzzle.decisions[0]!;
    const { losses } = saved;
    const solved = isSolved(losses);
    const grades = saved.choices.map((c) => grade(decision, c));
    const { best, bestSteps } = grades[0]!;
    const lead = best.win - decision.outcomes[1]!.win;
    const row = (g: Grade) =>
      h('li', {}, h('div', { class: 'row' }, draw.mark(g.mark), h('strong', { class: 'when' }, notation(g.chosenSteps)), h('span', {}, `${percent(g.chosen.win)} to win`)));
    const board = new Board(() => undefined);
    const next = this.#next(saved.number);
    const screen = this.show(
      'review',
      h('div', { class: 'head' }, header(GAME, saved.number),
        h('div', { class: 'ending' }, h('h1', {}, headline(losses)),
          h('p', { class: 'say' }, !solved
            ? 'Here’s the one that got away.'
            : lead >= 5
              ? `The next best move was ${(lead / 10).toFixed(1)} points behind.`
              : 'The next best move wins about as often, but for fewer points.'))),
      board.el,
      h('div', { class: 'below' },
        h('ol', { class: 'rows' }, ...grades.map(row),
          !solved && h('li', {}, h('div', { class: 'row answer' }, h('span', {}, 'Best'), h('strong', { class: 'when' }, notation(bestSteps)), h('span', {}, `${percent(best.win)} to win`)))),
        this.#sharing(saved, 'Share result'),
        next !== undefined && button(`Next puzzle: #${next}`, () => {
          this.#leaveLink();
          this.#home(next);
        }, 'second wide'),
        button('What the marks mean', () => this.#help(saved.number), 'quiet'),
        button('All puzzles', () => this.#list(), 'quiet')),
    );
    const tray = needsTray(decision);
    board.dice(decision.dice);
    board.set(solved ? decode(best.position) : decision.position, tray);
    if (!solved) {
      await wait(700);
      if (screen !== this.screen) return;
      await board.play(bestSteps);
      if (screen !== this.screen) return;
    }
    board.choose({ actions: new Map(), ...endpoints(bestSteps) });
  }

  #versus(saved: Saved, friend: SharedResult): void {
    const mine = rating(saved.losses);
    const theirs = rating(friend.losses);
    const who = friend.name || 'Your friend';
    const them = friend.name || 'your friend';
    const at = `${GAME.name}\u00a0#${saved.number}`;
    const gap = Math.abs(mine - theirs);
    const fewer = `${gap === 1 ? 'one try' : 'two tries'} fewer`;
    const missed = GAME.answers + 1;
    const [title, detail] =
      theirs < mine
        ? ['You’ve been pipped!', mine === missed ? `${who} solved ${at}.` : `${who} needed ${fewer} on ${at}.`]
        : theirs > mine
          ? ['You pipped them!', theirs === missed ? `You solved ${at}, and ${them} didn’t.` : `You needed ${fewer} than ${them} on ${at}.`]
          : ['Neck and neck', mine === missed ? `You and ${them} both missed it on ${at}.` : `You and ${them} both got ${at} in ${mine}.`];
    const row = (name: string, losses: readonly number[]) =>
      h('div', { class: 'player rival' },
        h('div', {}, h('strong', {}, name), h('p', {}, headline(losses))),
        h('div', { class: 'marks tries' }, ...losses.map((l) => draw.mark(markFor(l)))));
    this.show(
      'versus',
      draw.pippedArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, title!), h('p', { class: 'lead' }, detail!)),
        row(who, friend.losses),
        row('You', saved.losses),
        this.#sharing(saved, 'Send yours back'),
        button('Your full result', () => void this.#result(saved), 'quiet')),
    );
  }

  #sharing = (saved: Saved, text: string) =>
    sharing(this.#store, text, (name) => shareTries(saved.number, { losses: saved.losses, name }, this.#page));

  #problem = (error: unknown, retry: () => void) =>
    this.problem(error, retry, {
      offline: 'This puzzle isn’t saved on your device yet. Connect to the internet once and they’re all saved for playing offline.',
      others: 'All puzzles',
      list: () => (this.#index ? this.#list() : location.reload()),
    });
}
