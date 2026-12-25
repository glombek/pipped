import type { Day } from '../core/dates.ts';
import { CHECKERS, decode, off, pipCount, type Position, type Side } from '../core/position.ts';
import type { Dice } from '../core/rules.ts';
import type { Level } from '../engine/player.ts';

/** One game, saved after every roll and every turn. */
export interface Match {
  schema: 1;
  /** How well the computer plays Red. Left out when Red is a person. */
  level?: Level;
  /** Whose moves the tutor is checking. It can change part way through. */
  tutor?: Side[];
  /** The tutor has stopped a move or given a hint. */
  helped?: true;
  /** When this game is part of a match: the points that win it, and White's and Red's before this game. */
  race?: { to: number; before: [number, number] };
  /** When playing with the doubling cube: every double, by the turn it came before, and whether it was accepted. No answer yet if left out. */
  cube?: { doubles: { turn: number; taken?: boolean }[]; crawford?: true };
  startedOn: Day;
  /** The rolls so far, the current one included, so that closing the app can't change it. The first has White's die, then Red's. */
  rolls: Dice[];
  /** Where each finished turn ended, from White's side. */
  ends: string[];
}

export const START = '.B....e.c...Ee...C.E....b.';
/** Far more than any real game, but it keeps a damaged save from being read forever. */
const MOST_TURNS = 2000;

export const begin = (level: Level | undefined, startedOn: Day, extra: Pick<Match, 'tutor' | 'race' | 'cube'> = {}): Match => ({ schema: 1, ...(level && { level }), ...extra, startedOn, rolls: [], ends: [] });

export const position = (match: Match): Position => decode(match.ends.at(-1) ?? START);

/** Whose turn it was, or is. The higher opening die goes first, then they alternate. */
export function sideAt(match: Match, turn: number): Side {
  const [white, red] = match.rolls[0]!;
  return white > red === (turn % 2 === 0) ? 1 : -1;
}

export interface Outcome {
  winner: Side;
  /** 1, or 2 for a gammon, or 3 for a backgammon. */
  points: 1 | 2 | 3;
  /** How far the loser still had to go. */
  pips: number;
  /** What the cube multiplies the points by, when there is one. */
  cube?: number;
  /** The loser gave up rather than accept a double. */
  dropped?: true;
}

export function outcome(at: Position): Outcome | undefined {
  const winner = ([1, -1] as const).find((side) => off(at, side) === CHECKERS);
  if (winner === undefined) return undefined;
  const loser = -winner as Side;
  // The winner's home, and the bar of a loser who still had to come in there.
  const stuck = (winner === 1 ? at.slice(0, 7) : at.slice(19)).some((n) => n !== 0);
  return { winner, points: off(at, loser) > 0 ? 1 : stuck ? 3 : 2, pips: pipCount(at, loser) };
}

/** How a game ended, if it has: by bearing off, or by dropping a double. */
export function result(match: Match): Outcome | undefined {
  const at = position(match);
  const { cube } = match;
  if (!cube) return outcome(at);
  const value = 2 ** cube.doubles.filter((d) => d.taken).length;
  const last = cube.doubles.at(-1);
  if (last?.taken === false) {
    const winner = sideAt(match, last.turn);
    return { winner, points: 1, pips: pipCount(at, -winner as Side), cube: value, dropped: true };
  }
  const end = outcome(at);
  return end && { ...end, cube: value };
}

/** Points won, cube included. */
export const pointsOf = ({ points, cube = 1 }: Outcome): number => points * cube;

/** Each double comes from whoever has the cube, before rolling, and nothing follows one that's dropped. */
function goodCube(m: Match): boolean {
  const { doubles, crawford } = m.cube!;
  if (!Array.isArray(doubles) || doubles.length > 6 || (crawford !== undefined && (crawford !== true || doubles.length > 0))) return false;
  return doubles.every(({ turn, taken }, i) => {
    const before = doubles[i - 1];
    return Number.isInteger(turn) && turn > 0 && turn <= m.ends.length &&
      (!before || (turn > before.turn && sideAt(m, turn) !== sideAt(m, before.turn))) &&
      (taken === true || (i === doubles.length - 1 && (taken === undefined || taken === false) && turn === m.rolls.length));
  });
}

const goodRace = ({ to, before }: NonNullable<Match['race']>): boolean =>
  Number.isInteger(to) && to > 0 && Array.isArray(before) && before.length === 2 && before.every((n) => Number.isInteger(n) && n >= 0 && n < to);

export function readMatch(raw: string | null): Match | undefined {
  try {
    const m = JSON.parse(raw ?? 'null') as Match | null;
    // For its first hour the tutor was on or off for the whole game, and any game with it wasn't counted.
    if (m && (m.tutor as unknown) === true) Object.assign(m, { tutor: m.level ? [1] : [1, -1], helped: true });
    const ok =
      m?.schema === 1 &&
      (m.level === undefined || ['easy', 'medium', 'hard'].includes(m.level)) &&
      (m.tutor === undefined || (Array.isArray(m.tutor) && m.tutor.every((side) => side === 1 || side === -1))) &&
      (m.helped === undefined || m.helped === true) &&
      (m.race === undefined || goodRace(m.race)) &&
      typeof m.startedOn === 'string' &&
      Array.isArray(m.rolls) &&
      Array.isArray(m.ends) &&
      m.ends.length <= MOST_TURNS &&
      (m.rolls.length === m.ends.length || m.rolls.length === m.ends.length + 1) &&
      m.rolls.every((r) => Array.isArray(r) && r.length === 2 && r.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)) &&
      (m.rolls.length === 0 || m.rolls[0]![0] !== m.rolls[0]![1]);
    if (!ok || (m.cube !== undefined && !goodCube(m))) return undefined;
    m.ends.forEach(decode);
    return m;
  } catch {
    return undefined;
  }
}

export interface DiceCount {
  rolls: number;
  doubles: number;
  /** The average roll, counting doubles twice as they are played. Fair dice give 8.17. */
  average: number;
}

/** How the dice fell for one side. The opening roll belongs to whoever played it. */
export function countDice(match: Match, side: Side): DiceCount {
  const mine = match.rolls.filter((_, turn) => sideAt(match, turn) === side);
  const doubles = mine.filter(([a, b]) => a === b).length;
  const total = mine.reduce((sum, [a, b]) => sum + (a + b) * (a === b ? 2 : 1), 0);
  return { rolls: mine.length, doubles, average: mine.length ? total / mine.length : 0 };
}
