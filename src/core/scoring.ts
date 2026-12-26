/** Everything to tune after playtesting. Bump `version` when the points change. Marks are
 * worked out from the losses whenever they're shown, so changing those doesn't need it. */
export const SCORING = {
  version: 1,
  /** Losses are in thousandths of a point of equity. */
  bestUpTo: 20,
  smallUpTo: 80,
  /** From here to the line above is what players and analysis programs call a blunder. */
  blunderUpTo: 150,
  zeroFrom: 250,
  marks: {
    best: { emoji: '⚪', label: 'Best' },
    small: { emoji: '⭕', label: 'Small mistake' },
    blunder: { emoji: '🔴', label: 'Blunder' },
    big: { emoji: '🛑', label: 'Big blunder' },
  },
} as const;

export type Mark = keyof typeof SCORING.marks;

/** Where one game draws its lines. */
export interface Lines {
  readonly version: number;
  readonly bestUpTo: number;
  readonly smallUpTo: number;
  readonly blunderUpTo: number;
  readonly zeroFrom: number;
}

/** Bear off's own, because a loose checker there can cost far more. Version 0 marks its trial, so
 * a link to a trial result can never be taken for one from the real game. */
export const BEAR_OFF_LINES: Lines = { version: 0, bestUpTo: 20, smallUpTo: 100, blunderUpTo: 250, zeroFrom: 300 };

export interface Scoring {
  readonly lines: Lines;
  markFor(loss: number): Mark;
  pointsFor(loss: number): number;
  totalScore(losses: readonly number[]): number;
  isPerfect(losses: readonly number[]): boolean;
}

export function scoringWith(lines: Lines): Scoring {
  const { bestUpTo, smallUpTo, blunderUpTo, zeroFrom } = lines;
  const markFor = (loss: number): Mark => {
    if (loss <= bestUpTo) return 'best';
    if (loss <= smallUpTo) return 'small';
    return loss <= blunderUpTo ? 'blunder' : 'big';
  };
  const exactPoints = (loss: number): number => 100 * Math.min(1, Math.max(0, (zeroFrom - loss) / (zeroFrom - bestUpTo)));
  const isPerfect = (losses: readonly number[]): boolean => losses.every((l) => markFor(l) === 'best');
  return {
    lines,
    markFor,
    pointsFor: (loss) => Math.round(exactPoints(loss)),
    /** 100 is kept for a round without a single mistake. */
    totalScore: (losses) => {
      const average = losses.reduce((sum, loss) => sum + exactPoints(loss), 0) / losses.length;
      return isPerfect(losses) ? 100 : Math.min(99, Math.round(average));
    },
    isPerfect,
  };
}

/** Every game's but Bear off's. */
export const STANDARD = scoringWith(SCORING);
export const { markFor, pointsFor, totalScore, isPerfect } = STANDARD;
