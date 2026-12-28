import { Unavailable } from '../challenges/load.ts';
import { notation } from '../core/notation.ts';
import { encode, flip, type Position, type Side } from '../core/position.ts';
import type { Dice, Step } from '../core/rules.ts';
import { SCORING, markFor } from '../core/scoring.ts';
import type { Brain } from '../engine/brain.ts';
import { cost, weigh, type Verdict, type Way } from '../engine/tutor.ts';
import type { Tip } from './cube.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { endpoints } from './board.ts';
import type { Mover } from './mover.ts';
import { button, percent, winBar } from './shell.ts';

interface News {
  /** Someone has turned it on or off for their own moves. */
  turned: (side: Side, on: boolean) => void;
  /** It has given something away. */
  helped: () => void;
}

interface Lesson {
  /** From the mover's own side, as `flip` gives it for Red. So are the ends of `ways` and those passed around. */
  position: Position;
  dice: Dice;
  side: Side;
  ways: Map<string, Step[]>;
  /** Asks for the same move again, without rolling. */
  again: () => void;
}

/** A choice about the doubling cube, made before rolling or when offered a double. */
interface Dilemma<Advice, Choice extends string> {
  advice: () => Promise<Advice>;
  /** Shown as soon as it's known, if there's something to say. */
  tip: (advice: Advice) => Tip<Choice> | undefined;
  /** Why not to make a choice, if it's a bad one. */
  wrong?: (advice: Advice, choice: Choice) => Tip<Choice> | undefined;
  /** What each button says, the likelier choice last. */
  labels: Record<Choice, string>;
  /** On the cube. */
  value: number;
}

const thousandths = (way: Way): number => Math.round(way.win * 1000);

/** Checks each move before it's final, and shows the best one when asked. Knows the current roll and nothing about later ones. */
export class Tutor {
  #brain: Brain;
  #mover: Mover;
  /** The heading and what to do next. */
  #prompt: HTMLElement;
  /** Under the board. */
  #panel: HTMLElement;

  #news: News;
  #side: Side = 1;
  #on = false;
  #switch = h('button', { type: 'button', class: 'switch', role: 'switch', onclick: () => void this.#turn() }, 'Tutor');
  /** Hint goes in here too. */
  #helps = h('div', { class: 'helps' }, this.#switch);
  /** Starts or stops checking the move being made. */
  #lesson: { start: () => void; stop: () => void } | undefined;

  constructor(brain: Brain, mover: Mover, prompt: HTMLElement, panel: HTMLElement, news: News) {
    this.#brain = brain;
    this.#mover = mover;
    this.#prompt = prompt;
    this.#panel = panel;
    this.#news = news;
    prompt.insertBefore(this.#helps, mover.say);
    this.offer(undefined, false);
  }

  /** Sets the switch for whoever's turn it is, or puts it away. */
  offer(side: Side | undefined, on: boolean): void {
    // Keeps its space, so nothing jumps between turns.
    this.#helps.classList.toggle('away', side === undefined);
    this.#side = side ?? this.#side;
    this.#set(on);
  }

  #set(on: boolean): void {
    this.#on = on;
    this.#switch.setAttribute('aria-checked', String(on));
  }

  async #turn(): Promise<void> {
    const { say } = this.#mover;
    const on = !this.#on;
    const side = this.#side;
    this.#set(on);
    this.#news.turned(side, on);
    if (!on) {
      say.textContent = 'Tutor off.';
      return this.#lesson?.stop();
    }
    say.textContent = 'The tutor will stop you before a blunder.';
    this.#lesson?.start();
    try {
      await this.#brain.ready();
    } catch (error) {
      if (!this.#on || side !== this.#side) return;
      this.#set(false);
      this.#news.turned(side, false);
      this.#lesson?.stop();
      say.textContent = error instanceof Unavailable ? 'You’re offline, and the tutor isn’t saved on your device yet.' : 'Sorry, the tutor isn’t working.';
    }
  }

  /** Advises about the cube if the tutor is on, or once it's turned on. What it returns takes each press, and calls `choose` with the final choice. */
  consider<Advice, Choice extends string>({ advice, tip, wrong, labels, value }: Dilemma<Advice, Choice>, choose: (choice: Choice) => void): (choice: Choice) => void {
    let found: Promise<Advice | undefined> | undefined;
    // Without an answer, the choice is simply theirs.
    const find = () => (found ??= advice().catch(() => undefined));
    /** Once it has spoken, whatever they choose is final. */
    let spoken = false;
    let over = false;

    const finish = (choice: Choice) => {
      if (over) return;
      over = true;
      this.#lesson = undefined;
      this.#switch.disabled = false;
      this.#prompt.hidden = false;
      choose(choice);
    };
    const speak = ({ title, why, best }: Tip<Choice>) => {
      spoken = true;
      this.#news.helped();
      const heading = h('h1', { tabindex: '-1' }, title);
      this.#prompt.hidden = true;
      const choices = Object.entries<string>(labels).map(([choice, label]) => button(label, () => finish(choice as Choice), choice === best ? 'main' : 'second'));
      this.#panel.replaceChildren(h('div', { class: 'verdict' }, draw.cubeMark(value), h('div', {}, heading, h('p', {}, why))), h('div', { class: 'pair even' }, ...choices));
      heading.focus({ preventScroll: true });
    };
    const start = async () => {
      const known = await find();
      const said = known && tip(known);
      if (said && this.#on && !over && !spoken) speak(said);
    };
    this.#lesson = { start: () => void start(), stop: () => undefined };
    if (this.#on) void start();

    return async (choice) => {
      if (!this.#on || spoken) return finish(choice);
      const { say } = this.#mover;
      this.#switch.disabled = true;
      const slow = setTimeout(() => (say.textContent = 'The tutor is thinking…'), 250);
      const known = await find();
      clearTimeout(slow);
      // A tip that has just appeared deserves to be read first.
      if (over || spoken) return;
      const against = known && wrong?.(known, choice);
      if (against) speak(against);
      else finish(choice);
    };
  }

  /** Checks a move if the tutor is on, or once it's turned on. What it returns takes each confirmed move, and calls `play` with the final one. */
  watch({ position, dice, side, ways, again }: Lesson, play: (end: string) => void): (end: string) => void {
    const { board, say, controls } = this.#mover;
    let leads: Promise<Way[]> | undefined;
    /** Changes with every press, so a late answer or animation is ignored. */
    let pressed = 0;

    const finish = (end: string) => {
      stop();
      this.#lesson = undefined;
      this.#switch.disabled = false;
      this.#prompt.hidden = false;
      play(end);
    };
    const retry = () => {
      pressed++;
      this.#switch.disabled = false;
      this.#prompt.hidden = false;
      this.#panel.replaceChildren(...controls);
      again();
      this.#prompt.querySelector('h1')?.focus({ preventScroll: true });
    };
    /** Undefined if the player has moved on. */
    const patiently = async <T>(work: Promise<T>, words: string): Promise<{ done: T } | undefined> => {
      const mine = ++pressed;
      this.#mover.stop();
      this.#switch.disabled = true;
      const slow = setTimeout(() => mine === pressed && (say.textContent = words), 250);
      const done = await work;
      clearTimeout(slow);
      return mine === pressed ? { done } : undefined;
    };
    const mark = (steps: Step[]) => board.choose({ actions: new Map(), ...endpoints(steps) });
    const screen = (kind: 'best' | ReturnType<typeof markFor>, title: string, detail: string, ...rest: HTMLElement[]) => {
      this.#news.helped();
      const heading = h('h1', { tabindex: '-1' }, title);
      this.#prompt.hidden = true;
      this.#panel.replaceChildren(h('div', { class: 'verdict' }, draw.mark(kind), h('div', {}, heading, h('p', {}, detail))), ...rest);
      heading.focus({ preventScroll: true });
      board.dice(dice, undefined, side);
    };

    const pause = (verdict: Verdict) => {
      const { best, chosen, loss } = verdict;
      const kind = markFor(loss);
      const steps = ways.get(chosen.end)!;
      screen(kind, SCORING.marks[kind].label, cost(verdict),
        h('div', { class: 'bars costs' },
          winBar('You played', notation(steps), thousandths(chosen), kind),
          winBar('The best move', '', thousandths(best), 'best')),
        h('div', { class: 'pair even' }, button('Try again', retry), button('Show the best move', () => void show(best, verdict), 'second')),
        button('Play it anyway', () => finish(chosen.end), 'quiet'));
      mark(steps);
    };

    const show = async (best: Way, verdict?: Verdict) => {
      const mine = ++pressed;
      const steps = ways.get(best.end)!;
      screen('best', 'Best move', `${percent(thousandths(best))} chance of winning`,
        h('div', { class: 'bars' },
          ...(verdict ? [winBar('You played', notation(ways.get(verdict.chosen.end)!), thousandths(verdict.chosen), markFor(verdict.loss))] : []),
          winBar(verdict ? 'Best was' : 'Best is', notation(steps), thousandths(best), 'best')),
        h('div', { class: 'pair even' }, button('Try your own', retry, 'second'), button('Play it', () => finish(best.end))));
      board.choose({ actions: new Map() });
      await board.morph(side === 1 ? position : flip(position));
      if (mine !== pressed) return;
      await board.play(steps, side);
      if (mine === pressed) mark(steps);
    };

    const hint: HTMLElement = h('button', { type: 'button', class: 'hint', onclick: async () => {
      board.choose({ actions: new Map() });
      const found = await patiently(leads!, 'Looking for the best move…');
      if (!found) return;
      const best = found.done[0];
      if (best && ways.has(best.end)) return void show(best);
      hint.remove();
      retry();
      say.textContent = 'Sorry, no hint this time.';
    } }, 'Hint');

    const start = () => {
      // Worked out while the player thinks. A tutor that fails just stays quiet, so the game can go on.
      leads ??= this.#brain.leading(encode(position), dice).catch(() => []);
      this.#switch.before(hint);
    };
    const stop = () => {
      pressed++;
      hint.remove();
    };
    this.#lesson = { start, stop };
    if (this.#on) start();

    const check = async (end: string): Promise<Verdict | undefined> => {
      const found = await leads!;
      if (!found.length) return undefined;
      const chosen = found.find((way) => way.end === end) ?? (await this.#brain.look(end).catch(() => undefined));
      return chosen && weigh(found, chosen);
    };
    return async (end) => {
      if (!this.#on) return finish(end);
      const checked = await patiently(check(end), 'Checking your move…');
      if (!checked) return;
      const verdict = checked.done;
      if (verdict && verdict.loss > SCORING.smallUpTo) pause(verdict);
      else finish(end);
    };
  }
}
