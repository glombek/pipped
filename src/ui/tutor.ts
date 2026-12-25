import { notation } from '../core/notation.ts';
import { encode, flip, type Position, type Side } from '../core/position.ts';
import type { Dice, Step } from '../core/rules.ts';
import { SCORING, markFor } from '../core/scoring.ts';
import type { Brain } from '../engine/brain.ts';
import { cost, weigh, type Verdict, type Way } from '../engine/tutor.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { endpoints, type Mover } from './mover.ts';
import { button, percent, winBar } from './shell.ts';

interface Lesson {
  /** From the mover's own side, as `flip` gives it for Red. So are the ends of `ways` and those passed around. */
  position: Position;
  dice: Dice;
  side: Side;
  ways: Map<string, Step[]>;
  /** Asks for the same move again, without rolling. */
  again: () => void;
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

  constructor(brain: Brain, mover: Mover, prompt: HTMLElement, panel: HTMLElement) {
    this.#brain = brain;
    this.#mover = mover;
    this.#prompt = prompt;
    this.#panel = panel;
  }

  /** Starts working out the best move, and adds the Hint button. What it returns takes each confirmed move, and calls `play` with the final one. */
  watch({ position, dice, side, ways, again }: Lesson, play: (end: string) => void): (end: string) => void {
    const { board, say, controls } = this.#mover;
    // A tutor that fails just stays quiet, so the game can go on.
    const leads = this.#brain.leading(encode(position), dice).catch(() => []);
    /** Changes with every press, so a late answer or animation is ignored. */
    let pressed = 0;

    const finish = (end: string) => {
      pressed++;
      hint.remove();
      this.#prompt.hidden = false;
      play(end);
    };
    const retry = () => {
      pressed++;
      this.#prompt.hidden = false;
      this.#panel.replaceChildren(...controls);
      again();
      this.#prompt.querySelector('h1')?.focus({ preventScroll: true });
    };
    /** Undefined if the player has moved on. */
    const patiently = async <T>(work: Promise<T>, words: string): Promise<{ done: T } | undefined> => {
      const mine = ++pressed;
      this.#mover.stop();
      const slow = setTimeout(() => mine === pressed && (say.textContent = words), 250);
      const done = await work;
      clearTimeout(slow);
      return mine === pressed ? { done } : undefined;
    };
    const mark = (steps: Step[]) => board.choose({ actions: new Map(), ...(side === 1 && endpoints(steps)) });
    const screen = (kind: 'best' | ReturnType<typeof markFor>, title: string, detail: string, ...rest: HTMLElement[]) => {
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

    const hint = h('button', { type: 'button', class: 'hint', onclick: async () => {
      board.choose({ actions: new Map() });
      const found = await patiently(leads, 'Looking for the best move…');
      if (!found) return;
      const best = found.done[0];
      if (best && ways.has(best.end)) return void show(best);
      hint.remove();
      retry();
      say.textContent = 'Sorry, no hint this time.';
    } }, 'Hint');
    this.#prompt.insertBefore(hint, say);

    const check = async (end: string): Promise<Verdict | undefined> => {
      const found = await leads;
      if (!found.length) return undefined;
      const chosen = found.find((way) => way.end === end) ?? (await this.#brain.look(end).catch(() => undefined));
      return chosen && weigh(found, chosen);
    };
    return async (end) => {
      const checked = await patiently(check(end), 'Checking your move…');
      if (!checked) return;
      const verdict = checked.done;
      if (verdict && verdict.loss > SCORING.smallUpTo) pause(verdict);
      else finish(end);
    };
  }
}
