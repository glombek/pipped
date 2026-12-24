/** Everything to tune after playtesting. Bump `version` when any number changes. */
export const SCORING = {
  version: 1,
  /** Losses are in thousandths of a point of equity. */
  bestUpTo: 20,
  smallUpTo: 80,
  zeroFrom: 250,
  marks: {
    best: { emoji: '⚪', label: 'Best' },
    small: { emoji: '⭕', label: 'Small mistake' },
    big: { emoji: '🔴', label: 'Big mistake' },
  },
} as const;

export type Mark = keyof typeof SCORING.marks;

export function markFor(loss: number): Mark {
  return loss <= SCORING.bestUpTo ? 'best' : loss <= SCORING.smallUpTo ? 'small' : 'big';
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
