/**
 * 26 numbers from White's point of view: 1 to 24 are points, 25 is White's bar and
 * 0 is Red's bar. Positive is White, negative Red. Checkers borne off aren't stored.
 */
export type Position = readonly number[];

export const CHECKERS = 15;
export const WHITE_BAR = 25;
export const RED_BAR = 0;
/** Where a White checker goes when it is borne off. Shares its number with Red's bar, never its meaning. */
export const OFF = 0;

/** `.` is empty, `a` to `o` are 1 to 15 White checkers, `A` to `O` are Red's. */
export function encode(position: Position): string {
  return position
    .map((n) => (n === 0 ? '.' : String.fromCharCode((n > 0 ? 96 : 64) + Math.abs(n))))
    .join('');
}

export function decode(text: string): Position {
  if (!/^[.a-oA-O]{26}$/.test(text)) throw new Error('Unreadable position');
  const position = [...text].map((c) => {
    if (c === '.') return 0;
    const code = c.charCodeAt(0);
    return code > 96 ? code - 96 : 64 - code;
  });
  if (off(position, 1) < 0 || off(position, -1) < 0) throw new Error('Too many checkers');
  return position;
}

/** The same position from the other side. */
export function flip(position: Position): Position {
  return position.map((_, i) => -position[25 - i]! || 0);
}

export type Side = 1 | -1;

export function off(position: Position, side: Side): number {
  return CHECKERS - position.reduce((sum, n) => sum + Math.max(0, n * side), 0);
}

export function pipCount(position: Position, side: Side): number {
  const seen = side === 1 ? position : flip(position);
  return seen.reduce((sum, n, i) => sum + Math.max(0, n) * i, 0);
}
