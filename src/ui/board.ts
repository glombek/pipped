import { CHECKERS, OFF, WHITE_BAR, off, type Position, type Side } from '../core/position.ts';
import type { Dice, Step } from '../core/rules.ts';
import { checker, die } from './drawings.ts';
import { buzzing, h, still, wait } from './dom.ts';

/** Being chosen between. */
const look: { movable: 'ring' | 'dot' | 'dim'; doubles: 'ghost' | 'half' | 'label' } = { movable: 'dim', doubles: 'half', ...(globalThis as any).look };

const W = 358;
/** Trays for checkers borne off sit above and below, so the board itself stays as wide as ever. */
const TRAY = 27;
const FRAME = 16;
const SIDE = 10;
const COL = 26;
const BAR = 26;
const R = 12.6;
const HALF = 6 * COL;
const BAR_X = SIDE + HALF + BAR / 2;
export const MOVE_MS = 280;
const TUMBLES = 9;
const TUMBLE_MS = 65;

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
  /** Where it can go, and how many dice that takes. */
  targets?: Map<Place, number>;
  /** Which of White's checkers can move, when it matters. */
  movable?: Iterable<number> | undefined;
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
  #ticks = new Map<Place, HTMLInputElement>();
  #all: Piece[] = [];
  #height = 472;
  #tray = false;
  #choices: Choices = { actions: new Map() };
  /** Changes with every roll, so an earlier one stops tumbling. */
  #throw = 0;
  #tumbling = false;
  #rolled: { dice: Dice; left: readonly number[]; side: Side } | undefined;

  constructor(onTap: (place: Place) => void) {
    this.#svg.setAttribute('aria-hidden', 'true');
    this.#svg.append(this.#back, this.#pieces, this.#marks, this.#dice);
    const places: Place[] = [WHITE_BAR, ...Array.from({ length: 24 }, (_, i) => 24 - i), 'off'];
    const buttons = places.map((place) => {
      const button = h('button', { type: 'button', class: 'place', 'data-place': place });
      const tick = buzzing(button, () => onTap(place));
      if (tick) this.#ticks.set(place, tick);
      this.#buttons.set(place, button);
      return button;
    });
    this.#surface = h('div', { class: 'surface' }, this.#svg, ...buttons, ...this.#ticks.values());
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
    const wanted = Math.round(Math.min(472, Math.max(290, (height / width) * W - this.#extra)));
    if (wanted !== this.#height) {
      this.#height = wanted;
      this.#draw();
    }
    this.#surface.style.aspectRatio = `${W} / ${wanted + this.#extra}`;
    this.#surface.style.width = `${Math.min(width, (height * W) / (wanted + this.#extra))}px`;
  }

  /** Height taken by both trays. */
  get #extra(): number {
    return this.#tray ? 2 * TRAY : 0;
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

  /** Two dice tumble, then land. Resolves once they have. */
  async roll(dice: Dice, side: Side = 1): Promise<void> {
    this.dice(dice, undefined, side);
    if (still()) return;
    const thrown = this.#throw;
    this.#tumbling = true;
    let faces = [0, 0];
    for (let i = 0; i < TUMBLES; i++) {
      // Only for show: the real roll is already decided.
      faces = faces.map((last) => 1 + ((last + Math.floor(Math.random() * 5)) % 6));
      const lift = 10 * (1 - i / TUMBLES);
      this.#dice.innerHTML = faces.map((n, j) => this.#die(n, j, side, `translate(0 ${i % 2 ? -lift : 0}) rotate(${(Math.random() - 0.5) * 50 * (1 - i / TUMBLES)})`)).join('');
      await wait(TUMBLE_MS);
      if (thrown !== this.#throw) return;
    }
    this.#tumbling = false;
    this.#drawDice();
  }

  dice(dice?: Dice, left?: readonly number[], side: Side = 1): void {
    // All of them, unless told which are left. A double is played four times.
    this.#throw++;
    this.#tumbling = false;
    this.#rolled = dice && { dice, left: left ?? (dice[0] === dice[1] ? [...dice, ...dice] : dice), side };
    this.#drawDice();
  }

  choose(choices: Choices): void {
    const hadFocus = this.el.contains(document.activeElement);
    this.#choices = choices;
    this.#drawMarks();
    this.#describe();
    for (const [place, button] of this.#buttons) button.disabled = !choices.actions.has(place);
    for (const [place, tick] of this.#ticks) tick.disabled = !choices.actions.has(place);
    // Keyboard and screen reader players go straight from a chosen checker to where it can move.
    const next = [...(choices.targets?.keys() ?? [])][0] ?? [...choices.actions.keys()][0];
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
    if (place === 'off') return [SIDE + HALF + BAR + 9 + i * 9.8, side === 1 ? H + TRAY / 2 : -TRAY / 2];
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
        p.el.innerHTML = shape === 'off' ? `<rect x="-4" y="-9" width="8" height="18" rx="2" fill="${fill}" stroke="${edge}"/>` : checker(p.side, R);
      }
    }
  }

  #draw(): void {
    const H = this.#height;
    this.#svg.setAttribute('viewBox', `0 ${-this.#extra / 2} ${W} ${H + this.#extra}`);
    const L = H / 2 - FRAME - 24;
    let back = `<rect y="${-this.#extra / 2}" width="${W}" height="${H + this.#extra}" rx="14" fill="#072a33"/>`;
    for (const x of [SIDE, SIDE + HALF + BAR]) back += `<rect x="${x}" y="${FRAME}" width="${HALF}" height="${H - 2 * FRAME}" fill="#125461"/>`;
    back += `<rect x="${BAR_X - 1}" y="8" width="2" height="${H - 16}" fill="#3d7f8a"/>`;
    if (this.#tray) {
      for (const y of [5 - TRAY, H]) back += `<rect x="${SIDE + HALF + BAR}" y="${y}" width="${HALF}" height="${TRAY - 5}" rx="4" fill="#0b3c47"/>`;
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
        place === 'off' ? [SIDE + HALF + BAR, H - FRAME, HALF, FRAME + TRAY] : place === WHITE_BAR ? [BAR_X - BAR / 2, 0, BAR, H] : [pointX(place) - COL / 2, place <= 12 ? H / 2 : 0, COL, H / 2];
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
    this.#drawDice();
    this.#drawMarks();
    this.#describe();
  }

  /** One of a pair of dice, in the middle of the half where that side's dice land. */
  #die(n: number, i: number, side: Side, transform = ''): string {
    const x = SIDE + (side === 1 ? HALF + BAR : 0) + HALF / 2 + (i ? 23 : -23);
    return `<g transform="translate(${x} ${this.#height / 2}) ${transform}">${die(n, 40, -20, -20, side)}</g>`;
  }

  #drawDice(): void {
    if (this.#tumbling) return;
    if (!this.#rolled) return this.#dice.replaceChildren();
    const { dice, left, side } = this.#rolled;
    const FADED = 0.3;
    if (dice[0] !== dice[1]) {
      this.#dice.innerHTML = dice.map((n, i) => `<g opacity="${left.includes(n) ? 1 : FADED}">${this.#die(n, i, side)}</g>`).join('');
      return;
    }
    const n = dice[0];
    const x = SIDE + (side === 1 ? HALF + BAR : 0) + HALF / 2;
    const label = (text: string) => `<text class="double" x="${x}" y="${this.#height / 2 + 36}">${text}</text>`;
    if (look.doubles === 'ghost') {
      const s = 32;
      this.#dice.innerHTML = [0, 1, 2, 3].map((i) => {
        const dx = x - 73 + i * 38;
        const y = this.#height / 2 - 16;
        // The extra two are used up first.
        if (i < 2) return `<g opacity="${left.length > i ? 1 : FADED}">${die(n, s, dx, y, side)}</g>`;
        if (left.length <= i) return '';
        return `<g opacity=".5">${die(n, s, dx, y, side)}</g><rect x="${dx - 1}" y="${y - 1}" width="34" height="34" rx="8" fill="none" stroke="#fff" stroke-dasharray="4 3"/>`;
      }).join('') + label('Double: play it 4 times');
    } else if (look.doubles === 'half') {
      this.#dice.innerHTML = [0, 1].map((i) => {
        const uses = Math.min(2, Math.max(0, left.length - (1 - i) * 2));
        const at = this.#die(n, i, side);
        // Each die is played twice, and loses its left half after the first.
        const cx = x + (i ? 23 : -23);
        const cy = this.#height / 2;
        const half = `<svg x="${cx}" y="${cy - 20}" width="20" height="40" viewBox="${cx} ${cy - 20} 20 40">${at}</svg>`;
        return uses === 2 ? at : `<g opacity="${FADED}">${at}</g>${uses ? half : ''}`;
      }).join('') + label(left.length ? `Double: ${left.length} ${left.length === 1 ? 'move' : 'moves'}` : 'Double');
    } else {
      this.#dice.innerHTML = [0, 1].map((i) => `<g opacity="${left.length > i ? 1 : FADED}">${this.#die(n, i, side)}</g>`).join('') +
        `<g transform="translate(${x + 62} ${this.#height / 2})"><circle r="15" fill="#ffd84d"/><text class="times" y="5">×${left.length}</text></g>` + label('Double');
    }
  }

  #drawMarks(): void {
    const { selected, targets = new Map<Place, number>(), movable, ghosts = [], arrivals = [] } = this.#choices;
    const count = (place: Place) => this.#all.filter((p) => p.side === 1 && p.place === place).length;
    const ring = (place: Place, i: number, total: number, style: string) => {
      const [x, y] = this.#at(1, place, i, total);
      return `<circle cx="${x}" cy="${y}" r="${place === 'off' ? 10 : R}" ${style}/>`;
    };
    /** A dot for each die it takes, so it never depends on colour alone. */
    const target = (place: Place, dice: number) => {
      const color = dice === 1 ? '#ffd84d' : '#ff9ff3';
      const [x, y] = this.#at(1, place, count(place), count(place) + 1);
      const blot = this.#all.some((p) => p.side === -1 && p.place === place);
      const gap = dice > 2 ? 5.6 : 7;
      const dots = Array.from({ length: dice }, (_, i) => `<circle cx="${x + (i - (dice - 1) / 2) * gap}" cy="${y}" r="${dice > 2 ? 2.3 : 3}" fill="${color}" ${blot ? 'stroke="#4a0d08" stroke-width="1.4" paint-order="stroke"' : ''}/>`);
      // A checker that would be hit stays in full view.
      return ring(place, count(place), count(place) + 1, `fill="#0b3c47" fill-opacity="${blot ? 0 : 0.9}" stroke="${color}" stroke-width="${blot ? 3.4 : 2.6}"`) + dots.join('');
    };
    let marks = '';
    if (selected !== undefined) marks += ring(selected, count(selected) - 1, count(selected), 'fill="none" stroke="#ffd84d" stroke-width="3.4"');
    for (const [place, dice] of targets) marks += target(place, dice);
    const free = movable && new Set<Place>(movable);
    if (free && look.movable === 'dim') {
      for (const place of [WHITE_BAR, ...Array.from({ length: 24 }, (_, i) => i + 1)]) {
        // The chosen checker's own point keeps its colour even if it's the last that can move.
        if (free.has(place)) continue;
        for (let i = 0; i < count(place); i++) marks += ring(place, i, count(place), 'fill="#072a33" fill-opacity=".5"');
      }
    }
    if (selected === undefined && look.movable !== 'dim') {
      for (const m of free ?? []) {
        const [x, y] = this.#at(1, m, count(m) - 1, count(m));
        marks += look.movable === 'ring' ? `<circle cx="${x}" cy="${y}" r="${R + 0.6}" fill="none" stroke="#ffd84d" stroke-width="2.2"/>` : `<circle cx="${x}" cy="${y}" r="4" fill="#0f7a63"/>`;
      }
    }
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

