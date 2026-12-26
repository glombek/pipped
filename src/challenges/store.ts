import { dayOf, type Day } from '../core/dates.ts';
import type { Dice } from '../core/rules.ts';
import { ON_A_ROLL, type Game } from './games.ts';

/** One challenge, saved after every answer, so a closed app resumes. */
export interface Saved {
  schema: 1;
  type: string;
  number: number;
  scoring: number;
  /** The local date when it was started. Finishing after midnight still counts for that day. */
  startedOn: Day;
  /** The finished position chosen for each answer so far. */
  choices: string[];
  losses: number[];
  rolls: Dice[];
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'key' | 'length'>;

const NAME = 'pipped:name';

function readable(raw: string | null, number: number, game: Game): Saved | undefined {
  try {
    const s = JSON.parse(raw ?? 'null') as Saved | null;
    const ok =
      s?.schema === 1 &&
      s.type === game.type &&
      s.number === number &&
      typeof s.startedOn === 'string' &&
      Array.isArray(s.choices) &&
      Array.isArray(s.losses) &&
      Array.isArray(s.rolls) &&
      s.choices.length === s.losses.length &&
      s.rolls.length === s.losses.length &&
      s.rolls.every((r) => Array.isArray(r) && r.length === 2 && r.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)) &&
      s.losses.length <= game.answers &&
      s.losses.every((l) => Number.isInteger(l) && l >= 0);
    return ok ? s : undefined;
  } catch {
    return undefined;
  }
}

/** Falls back to memory if the browser refuses storage, so the game still works. */
export class Keep {
  #memory = new Map<string, string>();
  #storage: Storage | undefined;

  constructor(storage: Storage | undefined) {
    this.#storage = storage;
  }

  read(key: string): string | null {
    try {
      return this.#storage?.getItem(key) ?? this.#memory.get(key) ?? null;
    } catch {
      return this.#memory.get(key) ?? null;
    }
  }

  write(key: string, value: string): void {
    this.#memory.set(key, value);
    try {
      this.#storage?.setItem(key, value);
    } catch {
      // Full or blocked. The copy in memory lasts until the app closes.
    }
  }

  /** The player's name, shared by every game. */
  get name(): string {
    return this.read(NAME) ?? '';
  }

  set name(name: string) {
    this.write(NAME, name);
  }
}

/** Rounds of one of the games that come from challenge files. */
export class Store extends Keep {
  #game: Game;

  constructor(storage: Storage | undefined, game: Game) {
    super(storage);
    this.#game = game;
  }

  #key = (number: number): string => `pipped:${this.#game.folder ?? this.#game.type}:${number}`;

  load(number: number): Saved | undefined {
    return readable(this.read(this.#key(number)), number, this.#game);
  }

  save(saved: Saved): void {
    this.write(this.#key(saved.number), JSON.stringify(saved));
  }

  start(number: number, today: Day): Saved {
    return { schema: 1, type: this.#game.type, number, scoring: this.#game.scoring.lines.version, startedOn: today, choices: [], losses: [], rolls: [] };
  }

  /** Days of On a roll in a row, each finished and started on its own day. Today not played yet doesn't break it. */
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

/** A whole round of On a roll, or of another game with one answer to each decision. */
export const isFinished = (saved: Saved, game: Game = ON_A_ROLL): boolean => saved.losses.length === game.decisions;
