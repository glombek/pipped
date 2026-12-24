import type { Decision } from '../challenges/challenge.ts';
import { notation } from '../core/notation.ts';
import { OFF, WHITE_BAR, decode, encode, flip, off, pipCount, type Position } from '../core/position.ts';
import { Turn, type Dice, type Step } from '../core/rules.ts';
import { Board, type Choices } from './board.ts';
import { h } from './dom.ts';
import { undoIcon } from './drawings.ts';

type Place = number | 'off';

/** A board on which the player builds one move by tapping, then confirms it. */
export class Mover {
  readonly board: Board;
  /** Says what to do next. Goes wherever the screen wants it. */
  readonly say = h('p', { class: 'say', 'aria-live': 'polite' });
  readonly controls: HTMLElement[];
  #status = h('div');
  #undo = h('button', { type: 'button', class: 'second', onclick: () => void this.#takeBack() }, undoIcon(), 'Undo');
  #confirm = h('button', { type: 'button', class: 'main', onclick: () => this.#finish() }, 'Confirm move');
  #confirmed: (position: string) => void;
  #dice!: Dice;
  #opening = '';
  #refuse: (position: string) => string | undefined = () => undefined;
  #turn!: Turn;
  #selected: number | undefined;
  #tapped: (place: Place) => void = () => undefined;
  #still = true;
  /** Changes with every question, so an animation from an earlier one can't bring its choices back. */
  #asked = 0;

  constructor(confirmed: (position: string) => void) {
    this.#confirmed = confirmed;
    this.board = new Board((place) => this.#tapped(place));
    this.controls = [this.#status, h('div', { class: 'pair' }, this.#undo, this.#confirm)];
  }

  /** `tray` makes room for borne-off checkers. `refuse` can turn down a finished move, saying why. */
  ask({ position, dice }: { position: Position; dice: Dice }, tray: boolean, opening: string, refuse: (position: string) => string | undefined = () => undefined): void {
    this.#asked++;
    this.#dice = dice;
    this.#opening = opening;
    this.#refuse = refuse;
    this.#turn = new Turn(position, dice);
    this.#selected = undefined;
    this.#still = true;
    this.board.set(position, tray);
    this.#refresh();
  }

  /** Takes no more taps until the next question. */
  stop(position?: Position): void {
    this.#asked++;
    this.#still = false;
    this.#undo.disabled = this.#confirm.disabled = true;
    if (position) this.#status.replaceChildren(pips(position));
  }

  #refresh(): void {
    const turn = this.#turn;
    const options = turn.options();
    const starts = [...new Set(options.map((o) => o.from))];
    let selected = this.#selected;
    if (selected !== undefined && !starts.includes(selected)) selected = undefined;
    // A checker on the bar has to come in first, so save the tap.
    if (selected === undefined && starts.length === 1 && (starts[0] === WHITE_BAR || turn.played.length > 0)) selected = starts[0];
    this.#selected = selected;
    const destinations = selected === undefined ? new Map<number, Step[]>() : turn.destinations(selected);
    const actions: Choices['actions'] = new Map(starts.map((s) => [s, s === selected ? 'Selected' : 'Select']));
    const targets = [...destinations.keys()].map((to): Place => (to === OFF ? 'off' : to));
    for (const t of targets) actions.set(t, 'Move here');
    this.board.choose({ actions, selected, targets });
    this.board.dice(this.#dice, turn.remaining);

    const done = turn.complete;
    const refused = done ? this.#refuse(encode(turn.position)) : undefined;
    const left = [...new Set(turn.remaining)].join(' and ');
    this.say.textContent = done
      ? `${notation(turn.played)}. ${refused ?? 'Confirm when you’re happy.'}`
      : turn.played.length > 0
        ? `${notation(turn.played)} played. Now use the ${left}.`
        : this.#opening;
    this.#undo.disabled = turn.played.length === 0;
    this.#confirm.disabled = !done || refused !== undefined;
    this.#status.replaceChildren(pips(turn.position));

    this.#tapped = (place) => {
      if (!this.#still) return;
      const path = destinations.get(place === 'off' ? OFF : place);
      if (path && targets.includes(place)) return void this.#animate(() => this.#move(path));
      if (typeof place === 'number' && starts.includes(place)) {
        this.#selected = place === selected ? undefined : place;
        this.#refresh();
      }
    };
  }

  async #animate(change: () => Promise<void>): Promise<void> {
    const asked = this.#asked;
    this.#still = false;
    this.#selected = undefined;
    this.board.choose({ actions: new Map() });
    await change();
    if (asked !== this.#asked) return;
    this.#still = true;
    this.#refresh();
  }

  #move(path: Step[]): Promise<void> {
    for (const step of path) this.#turn.play(step);
    this.board.dice(this.#dice, this.#turn.remaining);
    return this.board.play(path);
  }

  async #takeBack(): Promise<void> {
    if (!this.#still || !this.#turn.undo()) return;
    this.#undo.disabled = this.#confirm.disabled = true;
    await this.#animate(() => this.board.morph(this.#turn.position));
  }

  #finish(): void {
    if (this.#still && this.#turn.complete) this.#confirmed(encode(this.#turn.position));
  }
}

const pips = (position: Position) =>
  h('p', { class: 'pips' }, h('span', {}, `You, White: ${pipCount(position, 1)} pips`), h('span', {}, `Computer, Red: ${pipCount(position, -1)}`));

/** Where the checkers left and landed, leaving out stops along the way. */
export function endpoints(steps: readonly Step[]): { ghosts: Place[]; arrivals: Place[] } {
  const ghosts: Place[] = [];
  const arrivals: Place[] = [];
  for (const { from, to } of steps) {
    const passing = arrivals.indexOf(from);
    if (passing >= 0) arrivals.splice(passing, 1);
    else ghosts.push(from);
    arrivals.push(to === OFF ? 'off' : to);
  }
  return { ghosts, arrivals };
}

/** Room for borne-off checkers, only when someone has some or could during this turn. */
export function needsTray(decision: Decision): boolean {
  const red = decision.reply && off(flip(decision.reply.position), 1) > 0;
  return red || off(decision.position, -1) > 0 || decision.outcomes.some((o) => off(decode(o.position), 1) > 0);
}
