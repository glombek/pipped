import { RED_BAR, type Position, type Side } from '../core/position.ts';
import type { Dice } from '../core/rules.ts';
import { SCORING, type Mark } from '../core/scoring.ts';
import { drawing } from './dom.ts';

/** Shared once per page by every drawn checker. */
export const gradients = `<svg width="0" height="0" class="defs" aria-hidden="true"><defs>
<linearGradient id="white" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#ddd2bd"/></linearGradient>
<linearGradient id="red" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#f4604f"/><stop offset="1" stop-color="#b3241a"/></linearGradient>
</defs></svg>`;

/** Red has a dot in the middle, so the sides never differ by colour alone. */
export function checker(side: Side, r: number, x = 0, y = 0): string {
  const white = side === 1;
  return `<ellipse cx="${x + r * 0.08}" cy="${y + r * 0.18}" rx="${r}" ry="${r}" fill="#031a20" fill-opacity=".45"/>
<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${white ? 'white' : 'red'})"/>
<circle cx="${x}" cy="${y}" r="${r * 0.66}" fill="${white ? '#f3ecdd' : '#cf2f23'}" stroke="${white ? '#cfc4ae' : '#9b1c13'}" stroke-width="${r * 0.09}"/>
${white ? '' : `<circle cx="${x}" cy="${y}" r="${r * 0.2}" fill="#ffd9d2"/>`}`;
}

/** Over a checker that matters: an exclamation mark, in place of Red's dot. */
export const warning = (r: number, x = 0, y = 0): string =>
  `<circle cx="${x}" cy="${y}" r="${r * 0.62}" fill="#fdfaf3"/><rect x="${x - r * 0.12}" y="${y - r * 0.44}" width="${r * 0.24}" height="${r * 0.5}" rx="${r * 0.08}" fill="#a8160c"/><circle cx="${x}" cy="${y + r * 0.3}" r="${r * 0.14}" fill="#a8160c"/>`;

const SPOTS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

/** White's dice are cream and Red's are red, like the checkers. */
export function die(n: number, size: number, x = 0, y = 0, side: Side = 1): string {
  const [face, spot] = side === 1 ? ['#fdfaf3', '#0b3c47'] : ['#cf2f23', '#fff'];
  const at = (i: number) => size * (0.25 + 0.25 * i);
  const spots = SPOTS[n]!.map((i) => `<circle cx="${x + at(i % 3)}" cy="${y + at(Math.floor(i / 3))}" r="${size * 0.088}" fill="${spot}"/>`);
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.22}" fill="${face}"/>${spots.join('')}`;
}

/** The doubling cube, centred on a spot. */
export function cube(value: number, size: number, x = 0, y = 0): string {
  const text = value > 9 ? 0.54 : 0.68;
  return `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" rx="${size * 0.2}" fill="#ffd84d" stroke="#8a6d10" stroke-width="${size * 0.05}"/>
<text class="cube" x="${x}" y="${y + size * text * 0.35}" style="font-size:${size * text}px">${value}</text>`;
}

export const cubeMark = (value: number): SVGSVGElement => drawing(`<svg class="mark" aria-hidden="true" viewBox="0 0 24 24">${cube(value, 22, 12, 12)}</svg>`);

export function smallDice([a, b]: Dice): SVGSVGElement {
  return drawing(`<svg class="small-dice" role="img" aria-label="${a}-${b}" viewBox="0 0 50 22" width="50" height="22">${die(a, 22)}${die(b, 22, 28)}</svg>`);
}

const SHAPES: Record<Mark, string> = {
  best: '<circle cx="12" cy="12" r="10" fill="#fdfaf3"/>',
  small: '<circle cx="12" cy="12" r="8.2" fill="none" stroke="#ff5a48" stroke-width="3.8"/>',
  blunder: '<circle cx="12" cy="12" r="10" fill="#ff5a48"/>',
  // A stop sign. The bar keeps it distinct from the plain circle at small sizes.
  big: '<path d="M7.5 1h9L23 7.5v9L16.5 23h-9L1 16.5v-9z" fill="#ff5a48"/><rect x="5.5" y="9.7" width="13" height="4.6" rx="1" fill="#fdfaf3"/>',
};

export function mark(kind: Mark): SVGSVGElement {
  return drawing(`<svg class="mark" role="img" aria-label="${SCORING.marks[kind].label}" viewBox="0 0 24 24">${SHAPES[kind]}</svg>`);
}

export function pending(current: boolean): SVGSVGElement {
  const shape = current
    ? '<circle cx="12" cy="12" r="9.5" fill="none" stroke="#a9d3cf" stroke-width="2" stroke-dasharray="4 3"/>'
    : '<circle cx="12" cy="12" r="4" fill="#a9d3cf" fill-opacity=".55"/>';
  return drawing(`<svg class="mark" aria-hidden="true" viewBox="0 0 24 24">${shape}</svg>`);
}

/** Tall points with checkers on them. The checkers always fit, whatever the shape of the space. */
function art(checkers: string): SVGSVGElement {
  // More points than the frame holds: they show at the sides when the space is wide.
  const points = Array.from({ length: 19 }, (_, n) => n - 8).map(
    (i) => `<polygon points="${i * 130 + 2},420 ${(i + 1) * 130 - 2},420 ${(i + 0.5) * 130},30" fill="${i % 2 ? '#0a3640' : '#a9d3cf'}"/>`,
  );
  return drawing(`<svg class="art" aria-hidden="true" viewBox="0 0 390 420" preserveAspectRatio="xMidYMax meet">${points.join('')}${checkers}</svg>`);
}

export const startArt = () => art(checker(-1, 76, 195, 296) + checker(1, 76, 195, 140));
/** A whole column of each side's checkers. */
export const preloadedArt = () => art([0, 1, 2].map((i) => checker(-1, 58, 104, 84 + i * 106) + checker(1, 58, 286, 336 - i * 106)).join(''));
export const freeArt = () => art(checker(-1, 70, 118, 262) + checker(1, 70, 272, 262) + die(5, 92, 92, 66) + die(3, 92, 206, 66));
/** One checker, all alone. */
export const blotArt = () => art(checker(1, 96, 195, 280));
/** Two white checkers together, and a red one waiting for a third. */
export const bearArt = () => art(checker(1, 58, 195, 344) + checker(1, 58, 195, 238) + checker(1, 58, 325, 344) + checker(-1, 58, 65, 344) + warning(58, 65, 344));
/** A white checker a nose ahead of a red one: pipped. */
export const pippedArt = () => art(checker(-1, 78, 130, 272) + checker(1, 78, 235, 164));
export const perfectArt = () => art(Array.from({ length: 8 }, (_, i) => checker(1, 54, 70 + i * 35, 336 - i * 35)).join(''));

/** Just White's home board and the bar, for showing two moves side by side. `label` describes it. */
export function homeBoard(position: Position, label: string): SVGSVGElement {
  const x = (point: number) => 48 + (6 - point) * 24;
  const points = [6, 5, 4, 3, 2, 1].map((p) =>
    `<polygon points="${x(p) - 11},104 ${x(p) + 11},104 ${x(p)},24" fill="${p % 2 ? '#a9d3cf' : '#0a3640'}"/><text x="${x(p)}" y="117">${p}</text>`);
  const whites = [6, 5, 4, 3, 2, 1].flatMap((p) => Array.from({ length: Math.max(0, position[p]!) }, (_, i) => checker(1, 11, x(p), 92 - i * 22)));
  const reds = Array.from({ length: -position[RED_BAR]! }, (_, i) => checker(-1, 11, 17, 92 - i * 22) + warning(11, 17, 92 - i * 22));
  return drawing(`<svg class="home-board" role="img" aria-label="${label}" viewBox="0 0 184 122"><rect width="184" height="122" rx="10" fill="#072a33"/><rect x="34" y="8" width="146" height="96" fill="#125461"/>${[...points, ...whites, ...reds].join('')}</svg>`);
}

/** All 36 rolls, with a cross on those that hit. */
export function rolls(hitting: readonly Dice[]): SVGSVGElement {
  const faces = [1, 2, 3, 4, 5, 6];
  const hit = (a: number, b: number) => hitting.some(([x, y]) => x === a && y === b);
  const cells = faces.flatMap((a) => faces.map((b) => {
    const [x, y] = [b * 22, a * 22];
    return `<rect x="${x + 1}" y="${y + 1}" width="20" height="20" rx="4" fill="${hit(a, b) ? '#ff5a48' : '#072a33'}"/>${hit(a, b) ? `<path d="m${x + 7} ${y + 7} 8 8m0-8-8 8" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>` : ''}`;
  }));
  const sides = faces.map((n) => die(n, 16, n * 22 + 3, 3, -1) + die(n, 16, 3, n * 22 + 3, -1));
  const said = hitting.filter(([a, b]) => a >= b).map((d) => d.join('-')).join(', ');
  return drawing(`<svg class="rolls" role="img" aria-label="${hitting.length} of Red’s 36 rolls hit: ${said}, either way round" viewBox="0 0 154 154">${sides.join('')}${cells.join('')}</svg>`);
}

const icon = (paths: string) => () =>
  drawing(`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${paths}</svg>`);
export const backIcon = icon('<path d="m15 5-7 7 7 7"/>');
export const undoIcon = icon('<path d="M8 5 3 10l5 5"/><path d="M3 10h11a6 6 0 0 1 0 12h-3"/>');
export const tickIcon = icon('<path d="m4 13 5.5 5.5L20 7"/>');
export const shareIcon = icon('<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 13v7h14v-7"/>');
