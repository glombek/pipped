import { SCORING, STANDARD } from '../core/scoring.ts';
import { ON_A_ROLL, type Game } from './games.ts';

export interface SharedResult {
  losses: number[];
  name: string;
}

const FORMAT = 1;
const MAX_LOSS = 36 ** 2 - 1;
export const MAX_NAME = 20;

/** Names come from strangers' links, so keep only something short and printable. */
export function cleanName(name: string): string {
  const plain = name.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...plain].slice(0, MAX_NAME).join('').trim();
}

/** `format.scoring.losses.name`: two base-36 characters for each answer, and no moves. */
export function encodeResult({ losses, name }: SharedResult, { lines } = STANDARD): string {
  const digits = losses.map((l) => Math.min(l, MAX_LOSS).toString(36).padStart(2, '0')).join('');
  return `${FORMAT}.${lines.version}.${digits}.${encodeURIComponent(cleanName(name))}`;
}

/** Undefined for anything that isn't a result, including one scored by other rules. Each game checks the losses make sense. */
export function readResult(fragment: string, { lines } = STANDARD): SharedResult | undefined {
  if (fragment.length > 300) return undefined;
  const match = /^#?(\d+)\.(\d+)\.([0-9a-z]+)\.(.*)$/s.exec(fragment);
  if (!match || Number(match[1]) !== FORMAT || Number(match[2]) !== lines.version) return undefined;
  const digits = match[3]!;
  if (digits.length % 2) return undefined;
  try {
    return {
      losses: digits.match(/../g)!.map((d) => parseInt(d, 36)),
      name: cleanName(decodeURIComponent(match[4]!)),
    };
  } catch {
    return undefined;
  }
}

/** A whole round of On a roll, or of another game with one answer to each decision. */
export function decodeResult(fragment: string, game: Game = ON_A_ROLL): SharedResult | undefined {
  const result = readResult(fragment, game.scoring);
  return result?.losses.length === game.decisions ? result : undefined;
}

export const resultLink = (page: string, number: number, result: SharedResult, scoring = STANDARD): string =>
  `${page}?c=${number}#${encodeResult(result, scoring)}`;

/** A score and its marks. */
export function scoreLines(losses: readonly number[], { scoring, cheer }: Game): string[] {
  return [
    `${scoring.totalScore(losses)}/100${scoring.isPerfect(losses) && cheer ? ` ${cheer}` : ''}`,
    losses.map((l) => SCORING.marks[scoring.markFor(l)].emoji).join(''),
  ];
}

export function shareText(number: number, result: SharedResult, page: string, game: Game = ON_A_ROLL): string {
  return [
    `Pipped: ${game.name} #${number}`,
    ...scoreLines(result.losses, game),
    resultLink(page, number, result, game.scoring),
  ].join('\n');
}

/** The challenge number in a link, if it has a sensible one. */
export function linkedNumber(search: string): number | undefined {
  const c = new URLSearchParams(search).get('c');
  return c && /^[1-9]\d{0,5}$/.test(c) ? Number(c) : undefined;
}
