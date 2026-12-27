import type { Decision } from '../challenges/challenge.ts';
import { notation } from '../core/notation.ts';
import { OFF, WHITE_BAR, decode, encode, flip, off, pipCount, type Position, type Side } from '../core/position.ts';
import { Turn, type Dice, type Step } from '../core/rules.ts';
import { Board, type Choices, type Trail } from './board.ts';
import { h } from './dom.ts';
import { undoIcon } from './drawings.ts';

type Place = number | 'off';

/** Only White's says pips, to save room. */
const pipsLeft = (position: Position, side: Side): string => `${pipCount(position, side)}${side === 1 ? ' pips' : ''}`;

/** A board on which the player builds one move by tapping, then confirms it. */
export class Mover {
  readonly board: Board;
  /** Says what to do next. Goes wherever the screen wants it. */
  readonly say = h('p', { class: 'say', 'aria-live': 'polite' });
  readonly controls: HTMLElement[];
  #status = h('div');
  #undo = h('button', { type: 'button', class: 'second', onclick: () => this.#takeBack() }, undoIcon(), 'Undo');
  #confirm = h('button', { type: 'button', class: 'main', onclick: () => this.#finish() }, 'Confirm move');
  #confirmed: (position: string) => void;
  #dice!: Dice;
  #opening = '';
  #refuse: (position: string) => string | undefined = () => undefined;
  #turn!: Turn;
  #selected: number | undefined;
  #tapped: (place: Place) => void = () => undefined;
  /** False while the dice roll, and between questions. */
  #open = true;
  #side: Side = 1;
  #names: readonly [string, string];
  #left: (position: Position, side: Side) => string;
  /** Counts slides, so only the latest one shows its choices when it ends. */
  #slides = 0;
  #tray = false;
  #sliding = false;
  /** Changes with every question, so an animation from an earlier one can't bring its choices back. */
  #asked = 0;

  /** `names` go with what's left, White's first. `left` counts it, in pips unless told otherwise. */
  constructor(confirmed: (position: string) => void, names: readonly [string, string] = ['You, White', 'Computer, Red'], left = pipsLeft) {
    this.#names = names;
    this.#left = left;
    this.#confirmed = confirmed;
    this.board = new Board((place) => this.#tapped(place));
    this.controls = [this.#status, h('div', { class: 'pair' }, this.#undo, this.#confirm)];
  }

  /** Who the next questions are for, and whether they sit at the far side. Their positions are always from their own side. */
  face(side: Side, turned = false): void {
    this.#side = side;
    this.board.face(side, turned);
  }

  /** From White's side, as the board wants it. */
  #seen(position: Position): Position {
    return this.#side === 1 ? position : flip(position);
  }

  #count(position: Position): void {
    const line = ([1, -1] as const).map((side, i) => `${this.#names[i]}: ${this.#left(this.#seen(position), side)}`);
    this.#status.replaceChildren(h('p', { class: 'pips' }, h('span', {}, line[0]!), h('span', {}, line[1]!)));
  }

  /** `tray` makes room for borne-off checkers. `refuse` can turn down a finished move, saying why. `roll` shows the dice being thrown. */
  ask({ position, dice }: { position: Position; dice: Dice }, tray: boolean, opening: string, refuse: (position: string) => string | undefined = () => undefined, roll = false): void {
    this.#asked++;
    this.#dice = dice;
    this.#opening = opening;
    this.#refuse = refuse;
    this.#turn = new Turn(position, dice);
    this.#selected = undefined;
    this.#sliding = false;
    this.#tray = tray;
    this.board.set(this.#seen(position), tray);
    this.#open = !roll;
    if (!roll) return this.#refresh();
    // Already there for screen readers and to hold its space, but out of sight until the dice land.
    this.say.textContent = opening;
    this.say.classList.add('waiting');
    this.#undo.disabled = this.#confirm.disabled = true;
    this.#count(position);
    const asked = this.#asked;
    this.board.choose({ actions: new Map() });
    void this.board.roll(dice, this.#side).then(() => {
      if (asked !== this.#asked) return;
      this.say.classList.remove('waiting');
      this.#open = true;
      this.#refresh();
    });
  }

  /** Takes no more taps until the next question. */
  stop(position?: Position): void {
    this.#asked++;
    this.#open = false;
    this.#settle();
    this.say.classList.remove('waiting');
    this.#undo.disabled = this.#confirm.disabled = true;
    if (position) this.#count(position);
  }

  /** While a checker slides, everything can be pressed but nothing is marked, as it isn't there yet. */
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
    const targets = new Map([...destinations].map(([to, path]): [Place, number] => [to === OFF ? 'off' : to, path.length]));
    for (const [t, dice] of targets) actions.set(t, dice === 1 ? 'Move here' : `Move here, using ${dice} dice`);
    this.board.choose(this.#sliding ? { actions } : { actions, selected, targets, movable: turn.complete ? undefined : starts });
    this.board.dice(this.#dice, turn.remaining, this.#side);

    const done = turn.complete;
    const refused = done ? this.#refuse(encode(turn.position)) : undefined;
    const { remaining } = turn;
    const double = this.#dice[0] === this.#dice[1];
    const left = !double ? `Now use the ${remaining.join(' and ')}.` : remaining.length === 1 ? 'One move left.' : `${remaining.length === 3 ? 'Three' : 'Two'} moves left.`;
    this.say.textContent = done
      ? `${notation(turn.played)}. ${refused ?? 'Confirm when you’re happy.'}`
      : turn.played.length > 0
        ? `${notation(turn.played)} played. ${left}`
        : this.#opening;
    this.#undo.disabled = turn.played.length === 0;
    this.#confirm.disabled = !done || refused !== undefined;
    this.#count(turn.position);

    this.#tapped = (place) => {
      if (!this.#open) return;
      const path = destinations.get(place === 'off' ? OFF : place);
      if (path && targets.has(place)) return void this.#slide(() => this.#move(path));
      if (typeof place === 'number' && starts.includes(place)) {
        this.#settle();
        this.#selected = place === selected ? undefined : place;
        this.#refresh();
      }
    };
  }

  /** Makes a move or takes one back. Whatever is pressed next counts at once, wherever the checkers have got to. */
  async #slide(change: () => Promise<void>): Promise<void> {
    this.#settle();
    const asked = this.#asked;
    const slide = ++this.#slides;
    this.#selected = undefined;
    this.#sliding = true;
    const moved = change();
    this.#refresh();
    await moved;
    if (asked !== this.#asked || slide !== this.#slides || !this.#sliding) return;
    this.#sliding = false;
    this.#refresh();
  }

  /** Puts any checker still sliding where it was going. */
  #settle(): void {
    if (!this.#sliding) return;
    this.#sliding = false;
    this.board.set(this.#seen(this.#turn.position), this.#tray);
  }

  #move(path: Step[]): Promise<void> {
    for (const step of path) this.#turn.play(step);
    this.board.dice(this.#dice, this.#turn.remaining, this.#side);
    return this.board.play(path, this.#side);
  }

  #takeBack(): void {
    if (!this.#open || this.#turn.played.length === 0) return;
    void this.#slide(() => {
      this.#turn.undo();
      return this.board.morph(this.#seen(this.#turn.position));
    });
  }

  #finish(): void {
    if (!this.#open || !this.#turn.complete) return;
    this.#settle();
    this.#confirmed(encode(this.#turn.position));
  }
}

/** Where each checker left and landed, leaving out stops along the way. */
export function endpoints(steps: readonly Step[]): { trails: Trail[] } {
  const trails: Trail[] = [];
  for (const step of steps) {
    const to = step.to === OFF ? 'off' : step.to;
    const passing = trails.find((t) => t.to === step.from);
    if (passing) Object.assign(passing, { to, dice: passing.dice + 1 });
    else trails.push({ from: step.from, to, dice: 1 });
  }
  return { trails };
}

/** Room for borne-off checkers, only when someone has some or could during this turn. */
export function needsTray(decision: Decision): boolean {
  const red = decision.reply && off(flip(decision.reply.position), 1) > 0;
  return red || off(decision.position, -1) > 0 || decision.outcomes.some((o) => off(decode(o.position), 1) > 0);
}
