/**
 * Runs wildbg's two networks, which judge a position for the player on turn. The inputs
 * follow wildbg's `inputs.rs` (MIT or Apache 2.0, see licences.txt). `npm run test:engine`
 * checks that the answers match.
 */

/** Pips as in `Position`, from the point of view of the player on turn. */
export type Pips = Int8Array;

/** Renamed whenever its contents change, because browsers keep their copy for good. */
export const FILE = 'engine/nets-1.bin';
export const LAYERS = { contact: [202, 300, 250, 200, 6], race: [186, 300, 250, 200, 6] } as const;

/** Points a game on average, and the chance of winning from 0 to 1, both for the same player. */
export interface Odds {
  equity: number;
  win: number;
}

/** Adding up to 1, for the player on turn: a plain win, a gammon and a backgammon, then the same for losing. */
export type Chances = readonly [number, number, number, number, number, number];

/** For a game that's over, worth 1 to 3 points, or -1 to -3. */
const certain = (points: number): Chances => [1, 2, 3, -1, -2, -3].map((n) => (n === points ? 1 : 0)) as unknown as Chances;

interface Layer {
  weights: Float32Array;
  bias: Float32Array;
  out: Float32Array;
}

function unpack(half: number): number {
  const sign = half & 0x8000 ? -1 : 1;
  const exponent = (half >> 10) & 31;
  const fraction = half & 1023;
  return sign * (exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : fraction * 2 ** -24);
}

class Net {
  #layers: Layer[] = [];
  #input: Float32Array;
  #squash: boolean;

  constructor(read: (length: number) => Float32Array, sizes: readonly number[], squash: boolean) {
    this.#input = new Float32Array(sizes[0]!);
    this.#squash = squash;
    for (let i = 1; i < sizes.length; i++) {
      const outputs = sizes[i]!;
      this.#layers.push({ weights: read(sizes[i - 1]! * outputs), bias: read(outputs), out: new Float32Array(outputs) });
    }
  }

  /** For the player on turn. `fill` sets the inputs, which start at zero. */
  chances(fill: (input: Float32Array) => void): Chances {
    let input = this.#input;
    input.fill(0);
    fill(input);
    this.#layers.forEach(({ weights, bias, out }, layer) => {
      const width = out.length;
      out.set(bias);
      for (let i = 0; i < input.length; i++) {
        const x = input[i]!;
        if (x === 0) continue; // Most of them, which is what makes this fast.
        for (let j = 0, w = i * width; j < width; j++, w++) out[j]! += x * weights[w]!;
      }
      if (layer < 3) {
        for (let j = 0; j < width; j++) {
          const y = out[j]!;
          out[j] = this.#squash ? Math.min(1, Math.max(0, y / 6 + 0.5)) : Math.max(0, y);
        }
      }
      input = out;
    });
    const top = Math.max(...input);
    const e = Array.from(input, (y) => Math.exp(y - top));
    const sum = e.reduce((a, b) => a + b);
    for (let i = 0; i < 6; i++) e[i]! /= sum;
    return e as unknown as Chances;
  }
}

/** Four inputs a point: one, two, three or more, and how many beyond three. */
function points(input: Float32Array, at: number, pips: Pips, from: number, to: number, side: 1 | -1): void {
  for (let i = from; i <= to; i++, at += 4) {
    const n = pips[i]! * side;
    if (n <= 0) continue;
    if (n === 1) input[at] = 1;
    else if (n === 2) input[at + 1] = 1;
    else {
      input[at + 2] = 1;
      input[at + 3] = n - 3;
    }
  }
}

export class Judge {
  #contact: Net;
  #race: Net;

  constructor(file: ArrayBuffer) {
    const halves = new Uint16Array(file);
    let at = 0;
    const read = (length: number) => Float32Array.from(halves.subarray(at, (at += length)), unpack);
    this.#contact = new Net(read, LAYERS.contact, true);
    this.#race = new Net(read, LAYERS.race, false);
    if (at !== halves.length) throw new Error('Damaged engine file');
  }

  equity = (pips: Pips): number => this.odds(pips).equity;

  /** For the player on turn, before they roll. */
  odds(pips: Pips): Odds {
    const [win, winGammon, winBackgammon, lose, loseGammon, loseBackgammon] = this.chances(pips);
    return {
      equity: win - lose + 2 * (winGammon - loseGammon) + 3 * (winBackgammon - loseBackgammon),
      win: win + winGammon + winBackgammon,
    };
  }

  chances(pips: Pips): Chances {
    let mine = 0;
    let theirs = 0;
    let last = 0;
    let first = 26;
    for (let i = 0; i < 26; i++) {
      const n = pips[i]!;
      if (n > 0) {
        mine += n;
        last = i;
      } else if (n < 0) {
        theirs -= n;
        if (first === 26) first = i;
      }
    }
    if (mine === 0) return certain(worth(pips, theirs, 0, 6));
    if (theirs === 0) return certain(-worth(pips, mine, 19, 25));
    const net = last > first ? this.#contact : this.#race;
    return net.chances((input) => {
      input[0] = 15 - mine;
      input[1] = 15 - theirs;
      if (net === this.#contact) {
        points(input, 2, pips, 25, 25, 1);
        points(input, 6, pips, 1, 24, 1);
        points(input, 102, pips, 0, 24, -1);
      } else {
        points(input, 2, pips, 1, 23, 1);
        points(input, 94, pips, 2, 24, -1);
      }
    });
  }
}

/** What a finished game is worth: a gammon if the loser has all 15 left, a backgammon if any are still in `from` to `to`. */
function worth(pips: Pips, left: number, from: number, to: number): number {
  if (left < 15) return 1;
  return pips.subarray(from, to + 1).some((n) => n !== 0) ? 3 : 2;
}
