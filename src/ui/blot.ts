import { decodeTries, gammonNote, headline, isOver, isSolved, rating, shareTries } from '../challenges/blot.ts';
import { grade, type Challenge, type Grade } from '../challenges/challenge.ts';
import { BLOT as GAME } from '../challenges/games.ts';
import { Loader } from '../challenges/load.ts';
import type { SharedResult } from '../challenges/share.ts';
import { Store, type Saved } from '../challenges/store.ts';
import { localDay } from '../core/dates.ts';
import { notation } from '../core/notation.ts';
import { decode } from '../core/position.ts';
import { SCORING, markFor } from '../core/scoring.ts';
import { Board } from './board.ts';
import { Daily } from './daily.ts';
import { h, wait } from './dom.ts';
import * as draw from './drawings.ts';
import { Mover, endpoints, needsTray } from './mover.ts';
import { brand, button, deviceStorage, header, marksKey, percent, sharing, tapping } from './shell.ts';

const WORDS = ['No', 'One', 'Two', 'Three'];

/** One position and three tries. */
export class Blot extends Daily {
  protected readonly noun = 'puzzle';

  protected store = new Store(deviceStorage(), GAME);
  protected loader: Loader;

  constructor(root: HTMLElement, base: string) {
    const loader = new Loader(base, GAME);
    super(root, base, GAME, loader);
    this.loader = loader;
  }

  protected read = decodeTries;

  protected status(number: number): Node | 'begun' | undefined {
    const saved = this.store.load(number);
    if (!saved?.losses.length) return undefined;
    return isOver(saved.losses) ? h('span', { class: 'marks' }, ...saved.losses.map((l) => draw.mark(markFor(l)))) : 'begun';
  }

  protected enter(number: number): void {
    const saved = this.store.load(number);
    if (saved && isOver(saved.losses)) return this.#finish(saved);
    const friend = this.friend?.number === number ? this.friend.result : undefined;
    const dated = number === this.today ? 'Everyone gets the same one today.' : this.dated(number);
    this.show(
      'start',
      draw.blotArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, GAME.name)),
        friend
          ? h('p', { class: 'lead' }, h('strong', {}, friend.name || 'A friend'), ' has challenged you. Three tries to find the best move, then see who did better.')
          : h('p', { class: 'lead' }, `One position. Three tries to find the best move. ${dated}`),
        h('div', { class: 'actions' },
          button(`${saved?.losses.length ? 'Carry on with' : 'Play'} puzzle #${number}`, () => void this.#load(number)),
          button('How it works', () => this.#help(number), 'quiet'),
          button('All puzzles', () => this.history(), 'quiet'))),
    );
  }

  #help(number: number): void {
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'A blot is a checker on its own, where it can be hit. Should you hit theirs, save yours, or leave one out on purpose? Find White’s best move.'),
      tapping(),
      h('p', {}, 'You get three tries. After a wrong one you see how much it would cost, but not why, and the board goes back to where it was. The fewer tries, the better.'),
      h('p', {}, 'Winning most often isn’t everything. A gammon, where the loser hasn’t borne off a single checker, counts double.'),
      marksKey(),
      h('p', { class: 'fine' }, 'Each puzzle comes from a game played by the wildbg engine, and is chosen because the move that looks natural is a blunder. The best move is always clearly better than the rest.'),
      button('Back', () => this.home(number)),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  async #load(number: number): Promise<void> {
    const puzzle = await this.#puzzle(number, () => void this.#load(number));
    if (!puzzle) return;
    void navigator.storage?.persist?.().catch(() => undefined);
    this.#play(puzzle, this.store.load(number) ?? this.store.start(number, localDay()));
  }

  /** Undefined if it couldn't be loaded, or the player has moved on. */
  async #puzzle(number: number, retry: () => void): Promise<Challenge | undefined> {
    const { screen } = this;
    this.busy = true;
    try {
      const puzzle = await this.loader.challenge(number);
      return screen === this.screen ? puzzle : undefined;
    } catch (error) {
      if (screen === this.screen) this.problem(error, retry);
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
    this.show('play', h('div', { class: 'head' }, header(GAME.name, `#${puzzle.number}`), top), board.el, panel);

    const frame = () => {
      top.replaceChildren(
        this.#tries(saved.losses, true),
        h('div', { class: 'prompt' }, h('h1', { tabindex: '-1' }, `White to play ${decision.dice.join('-')}`), mover.say));
      panel.replaceChildren(...mover.controls);
    };

    const ask = () => {
      mover.ask(decision, needsTray(decision), 'Tap a checker, then where it should go.', (position) =>
        saved.choices.includes(position) ? 'You’ve tried that one.' : undefined);
    };

    const answer = (position: string) => {
      const graded = grade(decision, position);
      saved.choices.push(position);
      saved.losses.push(graded.loss);
      saved.rolls.push(decision.dice);
      this.store.save(saved);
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
    const friend = this.friend;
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
    const row = (g: Grade) => {
      const note = gammonNote(best, g.chosen);
      return h('li', {}, h('div', { class: 'row' }, draw.mark(g.mark), h('strong', { class: 'when' }, notation(g.chosenSteps)), h('span', {}, `${percent(g.chosen.win)} to win`)), note !== undefined && h('p', { class: 'note' }, note));
    };
    const board = new Board(() => undefined);
    const screen = this.show(
      'review',
      h('div', { class: 'head' }, header(GAME.name, `#${saved.number}`),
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
        this.onward(saved.number),
        button('What the marks mean', () => this.#help(saved.number), 'quiet'),
        button('All puzzles', () => this.history(), 'quiet')),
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
        this.onward(saved.number),
        button('Your full result', () => {
          this.friend = undefined;
          void this.#result(saved);
        }, 'quiet')),
    );
  }

  #sharing = (saved: Saved, text: string) =>
    sharing(this.store, text, (name) => shareTries(saved.number, { losses: saved.losses, name }, this.page));
}
