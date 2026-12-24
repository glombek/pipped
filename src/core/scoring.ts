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

export function markFor(loss: number): Mark {
  if (loss <= SCORING.bestUpTo) return 'best';
  if (loss <= SCORING.smallUpTo) return 'small';
  return loss <= SCORING.blunderUpTo ? 'blunder' : 'big';
}

function exactPoints(loss: number): number {
  const { bestUpTo, zeroFrom } = SCORING;
  return 100 * Math.min(1, Math.max(0, (zeroFrom - loss) / (zeroFrom - bestUpTo)));
}

export const pointsFor = (loss: number): number => Math.round(exactPoints(loss));

/** 100 is kept for a round without a single mistake. */
export function totalScore(losses: readonly number[]): number {
  const average = losses.reduce((sum, loss) => sum + exactPoints(loss), 0) / losses.length;
  return isPerfect(losses) ? 100 : Math.min(99, Math.round(average));
}

export const isPerfect = (losses: readonly number[]): boolean => losses.every((l) => markFor(l) === 'best');
