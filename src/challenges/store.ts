import { dayOf, type Day } from '../core/dates.ts';
import type { Dice } from '../core/rules.ts';
import { SCORING } from '../core/scoring.ts';
import { GAME } from './on-a-roll.ts';

/** One challenge, saved after every decision, so a closed app resumes. */
export interface Saved {
  schema: 1;
  type: typeof GAME.type;
  number: number;
  scoring: number;
  /** The local date when it was started. Finishing after midnight still counts for that day. */
  startedOn: Day;
  /** The finished position chosen for each decision so far. */
  choices: string[];
  losses: number[];
  rolls: Dice[];
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'key' | 'length'>;

const PREFIX = `pipped:${GAME.type}:`;
const NAME = 'pipped:name';

function readable(raw: string | null, number: number): Saved | undefined {
  try {
    const s = JSON.parse(raw ?? 'null') as Saved | null;
    const ok =
      s?.schema === 1 &&
      s.type === GAME.type &&
      s.number === number &&
      typeof s.startedOn === 'string' &&
      Array.isArray(s.choices) &&
      Array.isArray(s.losses) &&
      Array.isArray(s.rolls) &&
      s.choices.length === s.losses.length &&
      s.rolls.length === s.losses.length &&
      s.rolls.every((r) => Array.isArray(r) && r.length === 2 && r.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)) &&
      s.losses.length <= GAME.decisions &&
      s.losses.every((l) => Number.isInteger(l) && l >= 0);
    return ok ? s : undefined;
  } catch {
    return undefined;
  }
}

/** Falls back to memory if the browser refuses storage, so the game still works. */
export class Store {
  #memory = new Map<string, string>();
  #storage: Storage | undefined;

  constructor(storage?: Storage) {
    this.#storage = storage;
  }

  #get(key: string): string | null {
    try {
      return this.#storage?.getItem(key) ?? this.#memory.get(key) ?? null;
    } catch {
      return this.#memory.get(key) ?? null;
    }
  }

  #set(key: string, value: string): void {
    this.#memory.set(key, value);
    try {
      this.#storage?.setItem(key, value);
    } catch {
      // Full or blocked. The copy in memory lasts until the app closes.
    }
  }

  load(number: number): Saved | undefined {
    return readable(this.#get(PREFIX + number), number);
  }

  save(saved: Saved): void {
    this.#set(PREFIX + saved.number, JSON.stringify(saved));
  }

  start(number: number, today: Day): Saved {
    return { schema: 1, type: GAME.type, number, scoring: SCORING.version, startedOn: today, choices: [], losses: [], rolls: [] };
  }

  get name(): string {
    return this.#get(NAME) ?? '';
  }

  set name(name: string) {
    this.#set(NAME, name);
  }

  /** Days in a row, each finished and started on its own day. Today not played yet doesn't break it. */
  streak(today: number, launch: Day): number {
    const counts = (n: number) => {
      const s = this.load(n);
      return s !== undefined && isFinished(s) && s.startedOn === dayOf(n, launch);
    };
    let n = counts(today) ? today : today - 1;
    let days = 0;
    while (n >= 1 && counts(n)) {
      days++;
      n--;
    }
    return days;
  }
}

export const isFinished = (saved: Saved): boolean => saved.losses.length === GAME.decisions;
