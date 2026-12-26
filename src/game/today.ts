import { decodeTries, headline as triesHeadline, isOver, rating as triesRating, triesLines } from '../challenges/blot.ts';
import { BEAR_OFF, BLOT, ON_A_ROLL, PRELOADED_DICE, type Game, type Named } from '../challenges/games.ts';
import { cleanName, decodeResult, encodeResult, scoreLines, type SharedResult } from '../challenges/share.ts';
import { Keep, Store, isFinished } from '../challenges/store.ts';
import { STANDARD, type Scoring } from '../core/scoring.ts';
import { outcome, position, readMatch } from './match.ts';
import { decodeGame, gameLines, headline, matchKey, pack, rating, unpack } from './preloaded-dice.ts';

type Losses = readonly number[];
type Storage = globalThis.Storage | undefined;

/** A game with something new every day. Its result is the numbers that go in its links. */
export interface DailyGame extends Named {
  readonly scoring: Scoring;
  /** The result, once finished. */
  result(storage: Storage, number: number): number[] | undefined;
  begun(storage: Storage, number: number): boolean;
  read(fragment: string): SharedResult | undefined;
  headline(losses: Losses): string;
  /** For the shared message. */
  lines(losses: Losses): string[];
  /** Higher is better. */
  rating(losses: Losses): number;
}

const answers = (game: Game) => (storage: Storage, number: number) => new Store(storage, game).load(number)?.losses ?? [];
const scored = (game: Game): DailyGame => ({
  type: game.type,
  name: game.name,
  scoring: game.scoring,
  result: (storage, number) => {
    const saved = new Store(storage, game).load(number);
    return saved && isFinished(saved, game) ? saved.losses : undefined;
  },
  begun: (storage, number) => answers(game)(storage, number).length > 0,
  read: (fragment) => decodeResult(fragment, game),
  headline: (losses) => `${game.scoring.totalScore(losses)}/100`,
  lines: (losses) => scoreLines(losses, game),
  rating: (losses) => game.scoring.totalScore(losses),
});

const match = (storage: Storage, number: number) => readMatch(new Keep(storage).read(matchKey(number)));
const ending = (losses: Losses) => unpack({ losses: [...losses], name: '' })!;

/** In the order to play them: the quick ones, then the whole game. */
export const DAILY: readonly DailyGame[] = [
  scored(ON_A_ROLL),
  {
    ...BLOT,
    result: (storage, number) => {
      const losses = answers(BLOT)(storage, number);
      return isOver(losses) ? losses : undefined;
    },
    begun: (storage, number) => answers(BLOT)(storage, number).length > 0,
    read: decodeTries,
    headline: triesHeadline,
    lines: triesLines,
    rating: (losses) => -triesRating(losses),
  },
  scored(BEAR_OFF),
  {
    ...PRELOADED_DICE,
    scoring: STANDARD,
    result: (storage, number) => {
      const saved = match(storage, number);
      const end = saved && outcome(position(saved));
      return end && pack(end, '').losses;
    },
    begun: (storage, number) => match(storage, number) !== undefined,
    read: decodeGame,
    headline: (losses) => headline(ending(losses)),
    lines: (losses) => gameLines(ending(losses)),
    rating: (losses) => rating(ending(losses)),
  },
];

/** One day's results, in the order of `DAILY`. Undefined for any game that isn't finished. */
export const dayResults = (storage: Storage, number: number): (number[] | undefined)[] => DAILY.map((game) => game.result(storage, number));

/** The first game that isn't finished, other than the one just played. */
export const nextGame = (results: readonly (Losses | undefined)[], played?: string): number =>
  DAILY.findIndex(({ type }, i) => !results[i] && type !== played);

export const allDone = (results: (number[] | undefined)[]): results is number[][] => results.every((losses) => losses !== undefined);

/** Everything a friend got in one day. */
export interface DayResult {
  results: number[][];
  name: string;
}

/** Each game's own result without a name, then the name, joined with dashes. The results never contain one. */
export const encodeDay = ({ results, name }: DayResult): string =>
  [...DAILY.map(({ scoring }, i) => encodeResult({ losses: results[i]!, name: '' }, scoring).slice(0, -1)), encodeURIComponent(cleanName(name))].join('-');

/** Comes from strangers' links, so each part is checked as that game's own link would be. */
export function decodeDay(fragment: string): DayResult | undefined {
  if (fragment.length > 500) return undefined;
  const parts = fragment.replace(/^#/, '').split('-');
  if (parts.length <= DAILY.length) return undefined;
  const name = parts.slice(DAILY.length).join('-');
  const read = DAILY.map((game, i) => game.read(`${parts[i]}.${name}`));
  if (!read.every((r) => r !== undefined)) return undefined;
  return { results: read.map(({ losses }) => losses), name: read[0]!.name };
}

/** One message for the whole day. */
export const shareDay = (number: number, day: DayResult, page: string): string =>
  [
    `Pipped: daily games #${number}`,
    ...DAILY.flatMap(({ name, lines }, i) => {
      const [first, ...marks] = lines(day.results[i]!);
      return [`${name}: ${first}`, ...marks];
    }),
    `${page}?c=${number}#${encodeDay(day)}`,
  ].join('\n');

/** Above zero where the first did better, below where the second did. */
export const compare = (game: DailyGame, mine: Losses, theirs: Losses): number => Math.sign(game.rating(mine) - game.rating(theirs));

/** A friend's challenge to a whole day, kept so that it can be played a game at a time. */
const rivalKey = (number: number) => `pipped:challenge:${number}`;
export const keepRival = (keep: Keep, number: number, rival: DayResult): void => keep.write(rivalKey(number), encodeDay(rival));
export const rivalFor = (keep: Keep, number: number): DayResult | undefined => decodeDay(keep.read(rivalKey(number)) ?? '');

/** The address of one of a day's games, with the friend's result for it if there is one. */
export function gameLink(i: number, number: number, today: number, rival?: DayResult): string {
  const { type, scoring } = DAILY[i]!;
  if (rival) return `./${type}?c=${number}#${encodeResult({ losses: rival.results[i]!, name: rival.name }, scoring)}`;
  return `./${type}${number === today ? '' : `?c=${number}`}`;
}
