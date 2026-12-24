import { CHECKERS, OFF, WHITE_BAR, off, type Position, type Side } from '../core/position.ts';
import type { Dice, Step } from '../core/rules.ts';
import { checker, die } from './drawings.ts';
import { h, wait } from './dom.ts';

const W = 358;
const TRAY = 26;
const FRAME = 16;
const SIDE = 10;
const COL = 26;
const BAR = 26;
const R = 12.6;
const HALF = 6 * COL;
const BAR_X = SIDE + HALF + BAR / 2;
export const MOVE_MS = 280;

const svgNS = 'http://www.w3.org/2000/svg';
const pointX = (n: number): number => {
  const i = n <= 12 ? 12 - n : n - 13;
  return SIDE + i * COL + (i > 5 ? BAR : 0) + COL / 2;
};

/** Everywhere is numbered from White's side. `off` is separate because 0 is Red's bar. */
type Place = number | 'off';
interface Piece {
  side: Side;
  place: Place;
  el: SVGGElement;
}

export interface Choices {
  /** Places that can be tapped, and what tapping does, for screen readers. */
  actions: Map<Place, string>;
  selected?: number | undefined;
  targets?: Iterable<Place>;
  ghosts?: Place[];
  arrivals?: Place[];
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
  #summary = h('p', { class: 'sr-only' });
  #buttons = new Map<Place, HTMLButtonElement>();
  #all: Piece[] = [];
  #height = 472;
  #tray = false;
  #choices: Choices = { actions: new Map() };
  #rolled: { dice: Dice; left: readonly number[]; side: Side } | undefined;

  constructor(onTap: (place: Place) => void) {
    this.#svg.setAttribute('aria-hidden', 'true');
    this.#svg.append(this.#back, this.#pieces, this.#marks, this.#dice);
    const places: Place[] = [WHITE_BAR, ...Array.from({ length: 24 }, (_, i) => 24 - i), 'off'];
    const buttons = places.map((place) => {
      const button = h('button', { type: 'button', class: 'place', 'data-place': place, onclick: () => onTap(place) });
      this.#buttons.set(place, button);
      return button;
    });
    this.#surface = h('div', { class: 'surface' }, this.#svg, ...buttons);
    this.el = h('div', { class: 'board', role: 'group', 'aria-label': 'Board' }, this.#summary, this.#surface);
    // The board keeps its full width and gives up height on short screens.
    new ResizeObserver(([entry]) => {
      this.#room = entry!.contentRect;
      this.#fit();
    }).observe(this.el);
    this.#draw();
  }

  #fit(): void {
    const { width, height } = this.#room ?? { width: 0, height: 0 };
    if (!width || !height) return;
    const wanted = Math.round(Math.min(472, Math.max(290, (height / width) * this.#width)));
    if (wanted !== this.#height) {
      this.#height = wanted;
      this.#draw();
    }
    this.#surface.style.aspectRatio = `${this.#width} / ${wanted}`;
    this.#surface.style.width = `${Math.min(width, (height * this.#width) / wanted)}px`;
  }

  get #width(): number {
    return W + (this.#tray ? TRAY : 0);
  }

  /** Shows a position at once. `tray` makes room for checkers borne off. */
  set(position: Position, tray: boolean): void {
    this.#tray = tray;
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

  dice(dice?: Dice, left?: readonly number[], side: Side = 1): void {
    // All of them, unless told which are left. A double is played four times.
    this.#rolled = dice && { dice, left: left ?? (dice[0] === dice[1] ? [...dice, ...dice] : dice), side };
    this.#drawDice();
  }

  choose(choices: Choices): void {
    const hadFocus = this.el.contains(document.activeElement);
    this.#choices = choices;
    this.#drawMarks();
    this.#describe();
    for (const [place, button] of this.#buttons) button.disabled = !choices.actions.has(place);
    // Keyboard and screen reader players go straight from a chosen checker to where it can move.
    const next = [...(choices.targets ?? [])][0] ?? [...choices.actions.keys()][0];
    if (hadFocus && next !== undefined) this.#buttons.get(next)?.focus({ preventScroll: true });
  }

  async play(steps: readonly Step[], side: Side = 1): Promise<void> {
    const seen = (at: number) => (side === 1 ? at : 25 - at);
    for (const step of steps) {
      const from = seen(step.from);
      const to: Place = step.to === OFF ? 'off' : seen(step.to);
      if (step.hit) this.#shift(-side as Side, to, side === 1 ? 0 : WHITE_BAR);
      this.#shift(side, from, to);
      this.#layout();
      this.#describe();
      await wait(MOVE_MS + 60);
    }
  }

  /** Slides whichever checkers differ to where they belong. */
  async morph(position: Position): Promise<void> {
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

  #at(side: Side, place: Place, i: number, count: number): [number, number] {
    const H = this.#height;
    if (place === 'off') return [W + TRAY / 2 - 4, side === 1 ? H - FRAME - 5 - i * 9 : FRAME + 5 + i * 9];
    if (place === WHITE_BAR || place === 0) {
      const away = 34 + i * Math.min(2 * R, (H / 2 - 70) / Math.max(1, count - 1));
      return [BAR_X, H / 2 - away * (place === 0 ? -1 : 1)];
    }
    const room = H / 2 - FRAME - 30;
    const gap = Math.min(2 * R, (room - 2 * R) / Math.max(1, count - 1));
    const depth = FRAME + R + 0.6 + i * gap;
    return [pointX(place), place <= 12 ? H - depth : depth];
  }

  #layout(): void {
    const counts = new Map<string, number>();
    for (const p of this.#all) counts.set(p.side + ':' + p.place, (counts.get(p.side + ':' + p.place) ?? 0) + 1);
    const placed = new Map<string, number>();
    for (const p of this.#all) {
      const key = p.side + ':' + p.place;
      const i = placed.get(key) ?? 0;
      placed.set(key, i + 1);
      const [x, y] = this.#at(p.side, p.place, i, counts.get(key)!);
      p.el.style.transform = `translate(${x}px, ${y}px)`;
      const shape = p.place === 'off' ? 'off' : 'flat';
      if (p.el.dataset.shape !== shape) {
        p.el.dataset.shape = shape;
        const [fill, edge] = p.side === 1 ? ['#f3ecdd', '#8d8471'] : ['#e0392c', '#7d150e'];
        p.el.innerHTML = shape === 'off' ? `<rect x="-9" y="-4" width="18" height="8" rx="2" fill="${fill}" stroke="${edge}"/>` : checker(p.side, R);
      }
    }
  }

  #draw(): void {
    const H = this.#height;
    this.#svg.setAttribute('viewBox', `0 0 ${this.#width} ${H}`);
    const L = H / 2 - FRAME - 24;
    let back = `<rect width="${this.#width}" height="${H}" rx="14" fill="#072a33"/>`;
    for (const x of [SIDE, SIDE + HALF + BAR]) back += `<rect x="${x}" y="${FRAME}" width="${HALF}" height="${H - 2 * FRAME}" fill="#125461"/>`;
    back += `<rect x="${BAR_X - 1}" y="8" width="2" height="${H - 16}" fill="#3d7f8a"/>`;
    if (this.#tray) {
      for (const y of [FRAME, H / 2 + 8]) back += `<rect x="${W - 3}" y="${y}" width="22" height="${H / 2 - FRAME - 8}" rx="3" fill="#0b3c47"/>`;
    }
    for (let n = 1; n <= 24; n++) {
      const x = pointX(n);
      const low = n <= 12;
      const base = low ? H - FRAME : FRAME;
      const tip = low ? base - L : base + L;
      back += `<polygon points="${x - COL / 2 + 0.8},${base} ${x + COL / 2 - 0.8},${base} ${x},${tip}" fill="${n % 2 ? '#a9d3cf' : '#0a3640'}"/>`;
      back += `<text x="${x}" y="${(low ? H - FRAME / 2 : FRAME / 2) + 4}">${n}</text>`;
    }
    this.#back.innerHTML = back;
    // No sliding when the board itself changes shape.
    this.#pieces.classList.add('jump');
    this.#layout();
    this.#pieces.getBoundingClientRect();
    this.#pieces.classList.remove('jump');
    for (const [place, button] of this.#buttons) {
      const [x, y, w, tall] =
        place === 'off' ? [W - 6, H / 2, TRAY + 6, H / 2] : place === WHITE_BAR ? [BAR_X - BAR / 2, 0, BAR, H] : [pointX(place) - COL / 2, place <= 12 ? H / 2 : 0, COL, H / 2];
      Object.assign(button.style, {
        left: `${(x / this.#width) * 100}%`,
        top: `${(y / H) * 100}%`,
        width: `${(w / this.#width) * 100}%`,
        height: `${(tall / H) * 100}%`,
      });
      button.hidden = place === 'off' && !this.#tray;
    }
    this.#drawDice();
    this.#drawMarks();
    this.#describe();
  }

  #drawDice(): void {
    if (!this.#rolled) return this.#dice.replaceChildren();
    const { dice, left, side } = this.#rolled;
    const size = 40;
    const double = dice[0] === dice[1];
    const shown = double ? Array<number>(4).fill(dice[0]) : [...dice];
    const spare = [...left];
    const s = double ? 32 : size;
    const x = SIDE + (side === 1 ? HALF + BAR : 0) + HALF / 2 - (shown.length * (s + 6) - 6) / 2;
    this.#dice.innerHTML = shown
      .map((n, i) => {
        const at = spare.indexOf(n);
        if (at >= 0) spare.splice(at, 1);
        return `<g opacity="${at >= 0 ? 1 : 0.35}">${die(n, s, x + i * (s + 6), this.#height / 2 - s / 2)}</g>`;
      })
      .join('');
  }

  #drawMarks(): void {
    const { selected, targets = [], ghosts = [], arrivals = [] } = this.#choices;
    const count = (place: Place) => this.#all.filter((p) => p.side === 1 && p.place === place).length;
    const ring = (place: Place, i: number, total: number, style: string, extra = '') => {
      const [x, y] = this.#at(1, place, i, total);
      return `<circle cx="${x}" cy="${y}" r="${place === 'off' ? 9 : R}" ${style}/>${extra && `<circle cx="${x}" cy="${y}" r="3.4" fill="#ffd84d"/>`}`;
    };
    let marks = '';
    if (selected !== undefined) marks += ring(selected, count(selected) - 1, count(selected), 'fill="none" stroke="#ffd84d" stroke-width="3.4"');
    for (const t of targets) marks += ring(t, count(t), count(t) + 1, 'fill="#0b3c47" fill-opacity=".9" stroke="#ffd84d" stroke-width="2.6"', 'dot');
    const seen = new Map<Place, number>();
    for (const g of ghosts) {
      const n = seen.get(g) ?? 0;
      seen.set(g, n + 1);
      marks += ring(g, count(g) + n, count(g) + n + 1, 'fill="none" stroke="#ffd84d" stroke-width="2.2" stroke-dasharray="4 3"');
    }
    seen.clear();
    for (const a of arrivals) {
      const n = seen.get(a) ?? 0;
      seen.set(a, n + 1);
      if (a !== 'off') marks += ring(a, count(a) - 1 - n, count(a), 'fill="none" stroke="#ffd84d" stroke-width="3"');
    }
    this.#marks.innerHTML = marks;
  }

  #describe(): void {
    const count = (side: Side, place: Place) => this.#all.filter((p) => p.side === side && p.place === place).length;
    const list = (side: Side, bar: number) => {
      const on = Array.from({ length: 24 }, (_, i) => 24 - i)
        .filter((n) => count(side, n))
        .map((n) => `${count(side, n)} on ${n}`);
      if (count(side, bar)) on.unshift(`${count(side, bar)} on the bar`);
      if (count(side, 'off')) on.push(count(side, 'off') === CHECKERS ? 'all borne off' : `${count(side, 'off')} borne off`);
      return on.join(', ');
    };
    this.#summary.textContent = `White has ${list(1, WHITE_BAR)}. Red has ${list(-1, 0)}.`;
    for (const [place, button] of this.#buttons) {
      const where = place === 'off' ? 'Bear off' : place === WHITE_BAR ? 'Bar' : `Point ${place}`;
      const w = count(1, place);
      const r = place === WHITE_BAR ? 0 : count(-1, place);
      const what = place === 'off' ? '' : w ? `, ${w} white` : r ? `, ${r} red` : ', empty';
      const action = this.#choices.actions.get(place);
      button.setAttribute('aria-label', where + what + (action ? `. ${action}` : ''));
    }
  }
}

