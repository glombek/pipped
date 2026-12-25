import type { Day } from '../core/dates.ts';
import type { Side } from '../core/position.ts';
import { begin, pointsOf, type Match, type Outcome } from './match.ts';

/** A match: games played one after another until someone has enough points. */
export type Race = NonNullable<Match['race']>;

/** White's and Red's points once a game has ended. Always worked out from the score before it, never saved. */
export const scoreAfter = ({ before: [white, red] }: Race, end: Outcome): [number, number] =>
  end.winner === 1 ? [white + pointsOf(end), red] : [white, red + pointsOf(end)];

/** Who won the match with this game, if it's been won. */
export const champion = (race: Race, end: Outcome): Side | undefined =>
  scoreAfter(race, end).some((points) => points >= race.to) ? end.winner : undefined;

/** Whether a finished game leaves a match still to be won. */
export const betweenGames = ({ race }: Match, end: Outcome): boolean => race !== undefined && champion(race, end) === undefined;

/** Whether the next game of a match is the one without doubling, after someone first gets within a point of winning. */
export function crawfordNext(match: Match, end: Outcome): boolean {
  const { race } = match;
  if (!match.cube || !race || !betweenGames(match, end)) return false;
  const close = (score: readonly number[]) => score.some((points) => points === race.to - 1);
  return close(scoreAfter(race, end)) && !close(race.before);
}

/** The next game with the same choices: on with the match, or a new one if it's been won. */
export const following = (match: Match, end: Outcome, day: Day): Match =>
  begin(match.level, day, {
    ...(match.tutor && { tutor: match.tutor }),
    ...(match.race && { race: { to: match.race.to, before: betweenGames(match, end) ? scoreAfter(match.race, end) : [0, 0] } }),
    ...(match.cube && { cube: { doubles: [], ...(crawfordNext(match, end) && { crawford: true as const }) } }),
  });
