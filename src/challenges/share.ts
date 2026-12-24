import { SCORING, isPerfect, markFor, totalScore } from '../core/scoring.ts';
import { GAME } from './on-a-roll.ts';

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

/** `format.scoring.losses.name`: two base-36 characters for each decision, and no moves. */
export function encodeResult({ losses, name }: SharedResult): string {
  const digits = losses.map((l) => Math.min(l, MAX_LOSS).toString(36).padStart(2, '0')).join('');
  return `${FORMAT}.${SCORING.version}.${digits}.${encodeURIComponent(cleanName(name))}`;
}

/** Undefined for anything that isn't exactly a result, including one scored by other rules. */
export function decodeResult(fragment: string): SharedResult | undefined {
  if (fragment.length > 300) return undefined;
  const match = /^#?(\d+)\.(\d+)\.([0-9a-z]+)\.(.*)$/s.exec(fragment);
  if (!match || Number(match[1]) !== FORMAT || Number(match[2]) !== SCORING.version) return undefined;
  const digits = match[3]!;
  if (digits.length !== GAME.decisions * 2) return undefined;
  try {
    return {
      losses: digits.match(/../g)!.map((d) => parseInt(d, 36)),
      name: cleanName(decodeURIComponent(match[4]!)),
    };
  } catch {
    return undefined;
  }
}

export function shareText(number: number, result: SharedResult, page: string): string {
  const { losses } = result;
  return [
    `Pipped: ${GAME.name} #${number}`,
    `${totalScore(losses)}/100${isPerfect(losses) ? ' I’m on a roll!' : ''}`,
    losses.map((l) => SCORING.marks[markFor(l)].emoji).join(''),
    `${page}?c=${number}#${encodeResult(result)}`,
  ].join('\n');
}

/** The challenge number in a link, if it has a sensible one. */
export function linkedNumber(search: string): number | undefined {
  const c = new URLSearchParams(search).get('c');
  return c && /^[1-9]\d{0,5}$/.test(c) ? Number(c) : undefined;
}
