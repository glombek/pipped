import { CHECKERS, OFF, WHITE_BAR, off, type Position, type Side } from '../core/position.ts';
import type { Dice, Step } from '../core/rules.ts';
import type { Cube } from '../game/cube.ts';
import { checker, cube, die, warning } from './drawings.ts';
import { buzzing, h, still, wait } from './dom.ts';

const FRAME = 16;
const SIDE = 10;
const BAR = 26;
/** Upright, trays for checkers borne off sit above and below, so the board itself stays as wide as ever. */
const TRAY = 27;
/** Sideways there's width to spare, so they go beside it. */
const SIDE_TRAY = 30;

/** How the board fills its space. Everything is measured in units that scale with it. */
interface Shape {
  /** Sideways, with wide points and the trays at the right. */
  wide: boolean;
  W: number;
  H: number;
  COL: number;
  HALF: number;
  BAR_X: number;
  R: number;
}
const shape = (wide: boolean, W: number, H: number): Shape => {
  const COL = (W - 2 * SIDE - BAR - (wide ? SIDE_TRAY : 0)) / 12;
  return { wide, W, H, COL, HALF: 6 * COL, BAR_X: SIDE + 6 * COL + BAR / 2, R: wide ? Math.min(14, COL * 0.49) : 12.6 };
};
const UPRIGHT = 358;
const WIDE_H = 290;

export const MOVE_MS = 280;
const TUMBLES = 9;
const TUMBLE_MS = 65;
/** How long both opening dice stay put before the winner takes them. */
const OPENING_MS = 900;
/** As long as `.opening` takes in the styles. */
const TAKE_MS = 600;

const svgNS = 'http://www.w3.org/2000/svg';
/** Pieces and buttons are numbered from White's side. `off` is separate because 0 is Red's bar. */
type Place = number | 'off';
interface Piece {
  side: Side;
  place: Place;
  el: SVGGElement;
}

/** Numbered from the side of whoever's moving, so their bar is always 25. */
export interface Choices {
  /** Places that can be tapped, and what tapping does, for screen readers. */
  actions: Map<Place, string>;
  selected?: number | undefined;
  /** Where it can go, and how many dice that takes. */
  targets?: Map<Place, number>;
  /** Which of their checkers can move, when it matters. */
  movable?: Iterable<number> | undefined;
  /** Checkers that have moved, marked where they left and where they landed. */
  trails?: readonly Trail[];
}
export interface Trail {
  from: Place;
  to: Place;
  /** How many the checker used. */
  dice: number;
}
/** Yellow for a checker moved with one die, pink with more, both when choosing a move and once it's made. */
const colorFor = (dice: number): string => (dice === 1 ? '#ffd84d' : '#ff9ff3');

const described = ({ value, owner, offered }: Cube & { offered?: boolean }): string =>
  offered ? `A double to ${value} is offered.` : `The doubling cube is on ${value}${owner ? `, and only ${owner === 1 ? 'White' : 'Red'} can use it` : ', for either side to use'}.`;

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

/** Draws a position and moves checkers. Knows nothing about rules or challenges. */
export class Board {
  readonly el: HTMLElement;
  #surface: HTMLElement;
  #room: { width: number; height: number } | undefined;
  #svg = document.createElementNS(svgNS, 'svg');
  #back = document.createElementNS(svgNS, 'g');
  #pieces = document.createElementNS(svgNS, 'g');
  #marks = document.createElementNS(svgNS, 'g');
  #dice = document.createElementNS(svgNS, 'g');
  #cubeEl = document.createElementNS(svgNS, 'g');
  #cube: (Cube & { offered?: boolean }) | undefined;
  /** Finds red checkers to point out, given the position. */
  #warn: (position: Position) => readonly number[] = () => [];
  #summary = h('p', { class: 'sr-only' });
  #buttons = new Map<Place, HTMLButtonElement>();
  #ticks = new Map<Place, HTMLInputElement>();
  #all: Piece[] = [];
  #shape = shape(false, UPRIGHT, 472);
  #tray = false;
  /** Whose turn it is. It's White's while the computer plays Red, as the player still counts from White's side. */
  #side: Side = 1;
  /** Whether they sit at the far side, reading the numbers from there. */
  #turned = false;
  #choices: Choices = { actions: new Map() };
  /** The latest move, numbered from White's side. It outlasts any change of choices. */
  #last: { trails: readonly Trail[]; side: Side } | undefined;
  /** Stops waiting for a tap to clear it. */
  #untilTap: AbortController | undefined;
  /** Changes with every roll, so an earlier one stops tumbling. */
  #throw = 0;
  #tumbling = false;
  #rolled: { dice: Dice; left: readonly number[]; side: Side } | undefined;

  constructor(onTap: (place: Place) => void) {
    this.#svg.setAttribute('aria-hidden', 'true');
    this.#svg.append(this.#back, this.#cubeEl, this.#pieces, this.#marks, this.#dice);
    const places: Place[] = [WHITE_BAR, ...Array.from({ length: 24 }, (_, i) => 24 - i), 'off'];
    const buttons = places.map((place) => {
      const button = h('button', { type: 'button', class: 'place', 'data-place': place });
      const tick = buzzing(button, () => onTap(this.#button(place)));
      if (tick) this.#ticks.set(place, tick);
      this.#buttons.set(place, button);
      return button;
    });
    this.#surface = h('div', { class: 'surface' }, this.#svg, ...buttons, ...this.#ticks.values());
    this.el = h('div', { class: 'board', role: 'group', 'aria-label': 'Board' }, this.#summary, this.#surface);
    new ResizeObserver(([entry]) => {
      this.#room = entry!.contentRect;
      this.#fit();
    }).observe(this.el);
    this.#draw();
  }

  #fit(): void {
    const { width, height } = this.#room ?? { width: 0, height: 0 };
    if (!width || !height) return;
    const across = Math.min(660, Math.round((width / height) * WIDE_H));
    // Upright, the board keeps its full width and gives up height on short screens.
    const upright = Math.round(Math.min(472, Math.max(290, (height / width) * UPRIGHT - (this.#tray ? 2 * TRAY : 0))));
    const next = across >= 350 ? shape(true, across, WIDE_H) : shape(false, UPRIGHT, upright);
    if (next.wide !== this.#shape.wide || next.W !== this.#shape.W || next.H !== this.#shape.H) {
      this.#shape = next;
      this.#draw();
    }
    const tall = next.H + this.#extra;
    this.#surface.style.aspectRatio = `${next.W} / ${tall}`;
    this.#surface.style.width = `${Math.min(width, (height * next.W) / tall)}px`;
  }

  /** Height taken by both trays. */
  get #extra(): number {
    return this.#tray && !this.#shape.wide ? 2 * TRAY : 0;
  }

  /** Who moves next, from the next `set` on. The checkers never move for it, only the numbers and marks. */
  face(side: Side, turned = false): void {
    this.#side = side;
    this.#turned = turned;
  }

  /** Between White's numbering and the mover's, either way. */
  #seen(place: Place): Place {
    return place === 'off' || this.#side === 1 ? place : 25 - place;
  }

  /** The same for buttons. There's one for the bar, whoever's checkers are on it. */
  #button(place: Place): Place {
    return place === WHITE_BAR ? place : this.#seen(place);
  }

  /** Points out red checkers, wherever `find` says they matter. */
  warn(find: (position: Position) => readonly number[]): void {
    this.#warn = find;
  }

  /** Where `find` says, from the pieces as they stand. */
  #warned(): readonly number[] {
    const position = Array<number>(26).fill(0);
    for (const { side, place } of this.#all) if (place !== 'off') position[place]! += side;
    return this.#warn(position);
  }

  /** Shows a position at once. `tray` makes room for checkers borne off. */
  set(position: Position, tray: boolean): void {
    this.#tray = tray;
    this.el.classList.toggle('trays', tray);
    this.#all = [];
    for (const side of [1, -1] as const) {
      const add = (place: Place, count: number) => {
        for (let i = 0; i < count; i++) {
          const el = document.createElementNS(svgNS, 'g');
          el.setAttribute('class', 'checker');
          this.#all.push({ side, place, el });
        }
      };
      position.forEach((n, i) => add(i, Math.max(0, n * side)));
      add('off', off(position, side));
    }
    this.#pieces.replaceChildren(...this.#all.map((p) => p.el));
    this.#draw();
    this.#fit();
  }

  /** Two dice tumble, then land. Resolves once they have. */
  async roll(dice: Dice, side: Side = 1): Promise<void> {
    this.dice(dice, undefined, side);
    if (still()) return;
    if (await this.#tumble((faces, turn) => faces.map((n, j) => this.#die(n, j, side, turn())).join(''))) {
      this.#tumbling = false;
      this.#drawDice();
    }
  }

  /** One die each, in each side's own half and colour. Then both go to whoever rolled higher, Red's still on the left so they never cross. */
  async rollOff(dice: Dice, winner: Side): Promise<void> {
    this.dice(dice, undefined, winner);
    if (still()) return;
    const higher = Math.max(...dice);
    const sides = dice.map((n) => (n === higher ? winner : (-winner as Side)));
    const own = (n: number, i: number, transform = '') =>
      `<g class="opening" data-side="${sides[i]}"><g transform="translate(${this.#diceX(sides[i]!)} ${this.#shape.H / 2}) ${transform}">${die(n, 40, -20, -20, winner)}<g class="own">${die(n, 40, -20, -20, sides[i])}</g></g></g>`;
    const thrown = this.#throw;
    if (!(await this.#tumble((faces, turn) => faces.map((n, i) => own(n, i, turn())).join('')))) return;
    this.#dice.innerHTML = dice.map((n, i) => own(n, i)).join('');
    this.#dice.getBoundingClientRect();
    await wait(OPENING_MS);
    if (thrown !== this.#throw) return;
    [...this.#dice.children].forEach((el, i) => {
      (el as SVGGElement).style.transform = `translate(${this.#diceX(winner) + 23 * sides[i]! - this.#diceX(sides[i]!)}px, 0)`;
      el.classList.add('taken');
    });
    await wait(TAKE_MS);
    if (thrown !== this.#throw) return;
    this.#tumbling = false;
    this.#drawDice();
  }

  /** `draw` gets the faces, and a function giving each die its own tilt. False if something else took over the dice. */
  async #tumble(draw: (faces: number[], turn: () => string) => string): Promise<boolean> {
    const thrown = this.#throw;
    this.#tumbling = true;
    let faces = [0, 0];
    for (let i = 0; i < TUMBLES; i++) {
      // Only for show: the real roll is already decided.
      faces = faces.map((last) => 1 + ((last + Math.floor(Math.random() * 5)) % 6));
      const lift = 10 * (1 - i / TUMBLES);
      this.#dice.innerHTML = draw(faces, () => `translate(0 ${i % 2 ? -lift : 0}) rotate(${(Math.random() - 0.5) * 50 * (1 - i / TUMBLES)})`);
      await wait(TUMBLE_MS);
      if (thrown !== this.#throw) return false;
    }
    return true;
  }

  dice(dice?: Dice, left?: readonly number[], side: Side = 1): void {
    // All of them, unless told which are left. A double is played four times.
    this.#throw++;
    this.#tumbling = false;
    this.#rolled = dice && { dice, left: left ?? (dice[0] === dice[1] ? [...dice, ...dice] : dice), side };
    this.#drawDice();
  }

  choose(choices: Choices): void {
    const focused = document.activeElement;
    const hadFocus = this.el.contains(focused);
    this.#choices = choices;
    this.#drawMarks();
    this.#describe();
    for (const [place, button] of this.#buttons) button.disabled = !choices.actions.has(this.#button(place));
    for (const [place, tick] of this.#ticks) tick.disabled = !choices.actions.has(this.#button(place));
    // Keyboard and screen reader players go straight from a chosen checker to where it can move. Otherwise they stay put if they can.
    const target = [...(choices.targets?.keys() ?? [])][0];
    const lost = ![...this.#buttons.values()].some((b) => b === focused && !b.disabled);
    const next = target ?? (lost ? [...choices.actions.keys()][0] : undefined);
    if (hadFocus && next !== undefined) this.#buttons.get(this.#button(next))?.focus({ preventScroll: true });
  }

  /** Marks a move just made, whoever's turn is next. It goes at the next tap anywhere or the next move, or only with a move if `keep`. */
  last(trails: readonly Trail[], side: Side, keep = false): void {
    this.#untilTap?.abort();
    const seen = (place: Place): Place => (place === 'off' || side === 1 ? place : 25 - place);
    this.#last = trails.length ? { trails: trails.map((t) => ({ ...t, from: seen(t.from), to: seen(t.to) })), side } : undefined;
    this.#drawMarks();
    if (!this.#last || keep) return;
    this.#untilTap = new AbortController();
    const { signal } = this.#untilTap;
    const clear = () => this.last([], side);
    document.addEventListener('pointerdown', clear, { signal, capture: true });
    document.addEventListener('keydown', ({ key }) => (key === 'Enter' || key === ' ') && clear(), { signal, capture: true });
  }

  /** Setting a new position part way through ends it there. With `marked`, each checker is marked as it sets off, as `last` does. */
  async play(steps: readonly Step[], side: Side = 1, marked = false): Promise<void> {
    this.last([], side);
    const pieces = this.#all;
    const seen = (at: number) => (side === 1 ? at : 25 - at);
    for (const [i, step] of steps.entries()) {
      const from = seen(step.from);
      const to: Place = step.to === OFF ? 'off' : seen(step.to);
      if (step.hit) this.#shift(-side as Side, to, side === 1 ? 0 : WHITE_BAR);
      this.#shift(side, from, to);
      this.#layout();
      // Yellow, then pink if the same checker goes on with another die.
      if (marked) this.last(endpoints(steps.slice(0, i + 1)).trails, side);
      this.#describe();
      await wait(MOVE_MS + 60);
      if (pieces !== this.#all) return;
    }
  }

  /** Slides whichever checkers differ to where they belong. */
  async morph(position: Position): Promise<void> {
    this.last([], 1);
    let moved = false;
    for (const side of [1, -1] as const) {
      const wanted = (place: Place) => (place === 'off' ? off(position, side) : Math.max(0, position[place]! * side));
      const has = (place: Place) => this.#all.filter((p) => p.side === side && p.place === place).length;
      const places: Place[] = [...Array(26).keys(), 'off'];
      const spare = places.flatMap((p) => Array<Place>(Math.max(0, has(p) - wanted(p))).fill(p));
      const short = places.flatMap((p) => Array<Place>(Math.max(0, wanted(p) - has(p))).fill(p));
      spare.forEach((from, i) => this.#shift(side, from, short[i]!));
      moved ||= spare.length > 0;
    }
    this.#layout();
    this.#describe();
    if (moved) await wait(MOVE_MS + 60);
  }

  #shift(side: Side, from: Place, to: Place): void {
    const i = this.#all.findLastIndex((p) => p.side === side && p.place === from);
    const [piece] = this.#all.splice(i, 1);
    if (!piece) return;
    piece.place = to;
    this.#all.push(piece);
    // On top while it travels. Reading the layout keeps the slide smooth after moving the element.
    this.#pieces.append(piece.el);
    piece.el.getBoundingClientRect();
  }

  #x(point: number): number {
    const { COL } = this.#shape;
    const i = point <= 12 ? 12 - point : point - 13;
    return SIDE + i * COL + (i > 5 ? BAR : 0) + COL / 2;
  }

  /** The middle of the half where a side's dice land. */
  #diceX(side: Side): number {
    const { HALF } = this.#shape;
    return SIDE + (side === 1 ? HALF + BAR : 0) + HALF / 2;
  }

  #at(side: Side, place: Place, i: number, count: number): [number, number] {
    const { H, W, R, HALF, BAR_X, wide } = this.#shape;
    if (place === 'off' && wide) return [W - SIDE_TRAY / 2 - 2, side === 1 ? H - FRAME - 5 - i * 7.9 : FRAME + 5 + i * 7.9];
    if (place === 'off') return [SIDE + HALF + BAR + 9 + i * 9.8, side === 1 ? H + TRAY / 2 : -TRAY / 2];
    if (place === WHITE_BAR || place === 0) {
      const away = 34 + i * Math.min(2 * R, (H / 2 - 70) / Math.max(1, count - 1));
      return [BAR_X, H / 2 - away * (place === 0 ? -1 : 1)];
    }
    const room = H / 2 - FRAME - 30;
    const gap = Math.min(2 * R, (room - 2 * R) / Math.max(1, count - 1));
    const depth = FRAME + R + 0.6 + i * gap;
    return [this.#x(place), place <= 12 ? H - depth : depth];
  }

  #layout(): void {
    const { R, wide } = this.#shape;
    const warned = this.#warned();
    const counts = new Map<string, number>();
    for (const p of this.#all) counts.set(p.side + ':' + p.place, (counts.get(p.side + ':' + p.place) ?? 0) + 1);
    const placed = new Map<string, number>();
    for (const p of this.#all) {
      const key = p.side + ':' + p.place;
      const i = placed.get(key) ?? 0;
      placed.set(key, i + 1);
      const [x, y] = this.#at(p.side, p.place, i, counts.get(key)!);
      p.el.style.transform = `translate(${x}px, ${y}px)`;
      const pointed = p.side === -1 && p.place !== 'off' && warned.includes(p.place);
      const look = p.place === 'off' ? (wide ? 'side' : 'off') : `flat${R}${pointed ? '!' : ''}`;
      if (p.el.dataset.shape !== look) {
        p.el.dataset.shape = look;
        const [fill, edge] = p.side === 1 ? ['#f3ecdd', '#8d8471'] : ['#e0392c', '#7d150e'];
        p.el.innerHTML = look === 'off' ? `<rect x="-4" y="-9" width="8" height="18" rx="2" fill="${fill}" stroke="${edge}"/>`
          : look === 'side' ? `<rect x="-10" y="-3.4" width="20" height="6.8" rx="2" fill="${fill}" stroke="${edge}"/>`
          : checker(p.side, R) + (pointed ? warning(R) : '');
      }
    }
  }

  #draw(): void {
    const { H, W, COL, HALF, BAR_X, wide } = this.#shape;
    this.#svg.setAttribute('viewBox', `0 ${-this.#extra / 2} ${W} ${H + this.#extra}`);
    const L = H / 2 - FRAME - 24;
    let back = `<rect y="${-this.#extra / 2}" width="${W}" height="${H + this.#extra}" rx="14" fill="#072a33"/>`;
    for (const x of [SIDE, SIDE + HALF + BAR]) back += `<rect x="${x}" y="${FRAME}" width="${HALF}" height="${H - 2 * FRAME}" fill="#125461"/>`;
    back += `<rect x="${BAR_X - 1}" y="8" width="2" height="${H - 16}" fill="#3d7f8a"/>`;
    if (wide) {
      for (const y of [FRAME, H / 2 + 6]) back += `<rect x="${W - SIDE_TRAY + 1}" y="${y}" width="24" height="${H / 2 - FRAME - 6}" rx="4" fill="#0b3c47"/>`;
    } else if (this.#tray) {
      for (const y of [5 - TRAY, H]) back += `<rect x="${SIDE + HALF + BAR}" y="${y}" width="${HALF}" height="${TRAY - 5}" rx="4" fill="#0b3c47"/>`;
    }
    for (let n = 1; n <= 24; n++) {
      const x = this.#x(n);
      const low = n <= 12;
      const base = low ? H - FRAME : FRAME;
      const tip = low ? base - L : base + L;
      back += `<polygon points="${x - COL / 2 + 0.8},${base} ${x + COL / 2 - 0.8},${base} ${x},${tip}" fill="${n % 2 ? '#a9d3cf' : '#0a3640'}"/>`;
      const y = low ? H - FRAME / 2 : FRAME / 2;
      back += `<text x="${x}" y="${y + 4}"${this.#turned ? ` transform="rotate(180 ${x} ${y})"` : ''}>${this.#seen(n)}</text>`;
    }
    this.#back.innerHTML = back;
    // No sliding when the board itself changes shape.
    this.#pieces.classList.add('jump');
    this.#layout();
    this.#pieces.getBoundingClientRect();
    this.#pieces.classList.remove('jump');
    for (const [place, button] of this.#buttons) {
      const [x, y, w, tall] =
        place === 'off' ? (wide ? [W - SIDE_TRAY - 3, this.#side === 1 ? H / 2 : 0, SIDE_TRAY + 3, H / 2] : [SIDE + HALF + BAR, this.#side === 1 ? H - FRAME : -TRAY, HALF, FRAME + TRAY]) : place === WHITE_BAR ? [BAR_X - BAR / 2, 0, BAR, H] : [this.#x(place) - COL / 2, place <= 12 ? H / 2 : 0, COL, H / 2];
      const full = H + this.#extra;
      for (const el of [button, this.#ticks.get(place)]) {
        if (!el) continue;
        Object.assign(el.style, {
          left: `${(x / W) * 100}%`,
          top: `${((y + this.#extra / 2) / full) * 100}%`,
          width: `${(w / W) * 100}%`,
          height: `${(tall / full) * 100}%`,
        });
        el.hidden = place === 'off' && !this.#tray;
      }
    }
    this.#drawCube();
    this.#drawDice();
    this.#drawMarks();
    this.#describe();
  }

  /** One of a pair of dice, in the middle of the half where that side's dice land. */
  #die(n: number, i: number, side: Side, transform = ''): string {
    const x = this.#diceX(side) + (i ? 23 : -23);
    return `<g transform="translate(${x} ${this.#shape.H / 2}) ${transform}">${die(n, 40, -20, -20, side)}</g>`;
  }

  /** Shows the doubling cube on the bar: in the middle while anyone can use it, else at its owner's edge. */
  cube(cube?: Cube & { offered?: boolean }): void {
    this.#cube = cube;
    this.#drawCube();
    this.#describe();
  }

  #drawCube(): void {
    if (!this.#cube) return this.#cubeEl.replaceChildren();
    const { value, owner = 0, offered } = this.#cube;
    const { H, BAR_X } = this.#shape;
    const y = H / 2 + owner * (H / 2 - 12.5);
    const ring = offered ? `<rect x="${BAR_X - 18}" y="${y - 18}" width="36" height="36" rx="9" fill="#072a33" stroke="#ffd84d" stroke-width="2" stroke-dasharray="4 3"/>` : '';
    this.#cubeEl.innerHTML = `<g${this.#turned ? ` transform="rotate(180 ${BAR_X} ${y})"` : ''}>${ring}${cube(value, offered ? 28 : 21, BAR_X, y)}</g>`;
  }

  #drawDice(): void {
    // Turned as one, so doubles still read from left to right.
    if (this.#turned) this.#dice.setAttribute('transform', `rotate(180 ${this.#diceX(this.#side)} ${this.#shape.H / 2})`);
    else this.#dice.removeAttribute('transform');
    if (this.#tumbling) return;
    if (!this.#rolled) return this.#dice.replaceChildren();
    const { dice, left, side } = this.#rolled;
    const FADED = 0.3;
    if (dice[0] !== dice[1]) {
      this.#dice.innerHTML = dice.map((n, i) => `<g opacity="${left.includes(n) ? 1 : FADED}">${this.#die(n, i, side)}</g>`).join('');
      return;
    }
    const n = dice[0];
    const x = this.#diceX(side);
    const label = (text: string) => `<text class="double" x="${x}" y="${this.#shape.H / 2 + 36}">${text}</text>`;
    const count = left.length;
    this.#dice.innerHTML = [0, 1, 2, 3].map((i) => {
      const dx = x - 73 + i * 38;
      const y = this.#shape.H / 2 - 16;
      if (i < 2) return `<g opacity="${count > i ? 1 : FADED}">${die(n, 32, dx, y, side)}</g>`;
      // Nobody rolled the other two, so they're ghosts. They're used up first, leaving their outlines.
      const face = count > i ? `<g opacity=".5">${die(n, 32, dx, y, side)}</g>` : '';
      return `${face}<rect class="ghost" x="${dx - 1}" y="${y - 1}" width="34" height="34" rx="8" fill="none" stroke="#fff" stroke-opacity="${face ? 1 : 0.6}" stroke-dasharray="4 3"/>`;
    }).join('') + label(count === 4 ? 'Double: play it 4 times' : count ? `Double: ${count} ${count === 1 ? 'move' : 'moves'} left` : 'Double');
  }

  #drawMarks(): void {
    const choices = this.#choices;
    const side = this.#side;
    const all = (places: Iterable<Place> = []) => [...places].map((p) => this.#seen(p));
    const selected = choices.selected === undefined ? undefined : this.#seen(choices.selected);
    const targets = [...(choices.targets ?? [])].map(([place, dice]) => [this.#seen(place), dice] as const);
    const count = (place: Place) => this.#all.filter((p) => p.side === side && p.place === place).length;
    const { R } = this.#shape;
    const ring = (place: Place, i: number, total: number, style: string) => {
      const [x, y] = this.#at(side, place, i, total);
      return `<circle cx="${x}" cy="${y}" r="${place === 'off' ? 10 : R}" ${style}/>`;
    };
    /** A dot for each die it takes, so it never depends on colour alone. */
    const target = (place: Place, dice: number) => {
      const color = colorFor(dice);
      const [x, y] = this.#at(side, place, count(place), count(place) + 1);
      const blot = this.#all.some((p) => p.side === -side && p.place === place);
      const gap = dice > 2 ? 5.6 : 7;
      const dots = Array.from({ length: dice }, (_, i) => `<circle cx="${x + (i - (dice - 1) / 2) * gap}" cy="${y}" r="${dice > 2 ? 2.3 : 3}" fill="${color}" ${blot ? 'stroke="#4a0d08" stroke-width="1.4" paint-order="stroke"' : ''}/>`);
      // A checker that would be hit stays in full view.
      return ring(place, count(place), count(place) + 1, `fill="#0b3c47" fill-opacity="${blot ? 0 : 0.9}" stroke="${color}" stroke-width="${blot ? 3.4 : 2.6}"`) + dots.join('');
    };
    let marks = '';
    if (selected !== undefined) marks += ring(selected, count(selected) - 1, count(selected), 'fill="none" stroke="#ffd84d" stroke-width="3.4"');
    for (const [place, dice] of targets) marks += target(place, dice);
    if (selected === undefined) {
      // Not gold, which means chosen.
      for (const m of all(choices.movable)) marks += ring(m, count(m) - 1, count(m), 'fill="none" stroke="#3aa0ff" stroke-width="2.8"');
    }
    for (const { el } of this.#all) el.querySelector('.halo')?.remove();
    marks += this.#trails((choices.trails ?? []).map((t) => ({ ...t, from: this.#seen(t.from), to: this.#seen(t.to) })), side);
    if (this.#last) marks += this.#trails(this.#last.trails, this.#last.side);
    this.#marks.innerHTML = marks;
  }

  /** A dotted outline where each checker left. The checker itself gets a glow, which goes wherever it does. Numbered from White's side. */
  #trails(trails: readonly Trail[], side: Side): string {
    const { R, wide } = this.#shape;
    const at = (place: Place) => this.#all.filter((p) => p.side === side && p.place === place);
    return trails.map(({ from, to, dice }, i) => {
      const color = colorFor(dice);
      const earlier = trails.slice(0, i);
      const left = at(from).length + earlier.filter((t) => t.from === from).length;
      const [x, y] = this.#at(side, from, left, left + 1);
      // The last to land is on top.
      const there = at(to);
      const piece = there[there.length - trails.filter((t) => t.to === to).length + earlier.filter((t) => t.to === to).length];
      const [w, h] = wide ? [20, 6.8] : [8, 18];
      const off = to === 'off';
      const halo = (style: string) =>
        off ? `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="2" fill="none" stroke="${color}" ${style}/>` : `<circle r="${R}" fill="none" stroke="${color}" ${style}/>`;
      piece?.el.insertAdjacentHTML('beforeend', `<g class="halo">${halo(`stroke-opacity=".4" stroke-width="${off ? 6 : 9}"`)}${halo(`class="landed" stroke-width="${off ? 2.2 : 3}"`)}</g>`);
      return `<circle class="left" cx="${x}" cy="${y}" r="${R}" fill="none" stroke="${color}" stroke-width="2.4" stroke-dasharray="4 3"/>`;
    }).join('');
  }

  #describe(): void {
    const count = (side: Side, place: Place) => this.#all.filter((p) => p.side === side && p.place === place).length;
    const list = (side: Side, bar: number) => {
      const on = Array.from({ length: 24 }, (_, i) => 24 - i)
        .filter((n) => count(side, this.#seen(n)))
        .map((n) => `${count(side, this.#seen(n))} on ${n}`);
      if (count(side, bar)) on.unshift(`${count(side, bar)} on the bar`);
      if (count(side, 'off')) on.push(count(side, 'off') === CHECKERS ? 'all borne off' : `${count(side, 'off')} borne off`);
      return on.join(', ');
    };
    const warned = this.#warned().map((at) => (at === 0 ? 'the bar' : `point ${this.#seen(at)}`));
    const dangers = warned.length > 0 ? ` Red can still hit from ${warned.join(' and ')}.` : '';
    this.#summary.textContent = `White has ${list(1, WHITE_BAR)}. Red has ${list(-1, 0)}.${dangers}${this.#cube ? ` ${described(this.#cube)}` : ''}`;
    for (const [place, button] of this.#buttons) {
      const where = place === 'off' ? 'Bear off' : place === WHITE_BAR ? 'Bar' : `Point ${this.#seen(place)}`;
      const at = place === WHITE_BAR ? this.#seen(place) : place;
      const w = count(1, at);
      const r = count(-1, at);
      const what = place === 'off' ? '' : w ? `, ${w} white` : r ? `, ${r} red` : ', empty';
      const action = this.#choices.actions.get(this.#button(place));
      button.setAttribute('aria-label', where + what + (action ? `. ${action}` : ''));
    }
  }
}

