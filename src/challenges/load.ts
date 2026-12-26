import type { Day } from '../core/dates.ts';
import { parseChallenge, type Challenge } from './challenge.ts';
import type { Game } from './games.ts';

/** Kept separate from the app's files, so an app update never throws challenges away. */
export const CACHE = 'pipped-challenges-v1';
export const DAYS_AHEAD = 30;

export interface Index {
  launch: Day;
  last: number;
}

export class Unavailable extends Error {}

export class Loader {
  #folder: string;
  #game: Game;

  constructor(base: string, game: Game) {
    this.#game = game;
    this.#folder = `${base}challenges/${game.folder ?? game.type}/`;
  }

  #url = (file: string): string => new URL(this.#folder + file, location.href).href;

  async #cache(): Promise<Cache | undefined> {
    try {
      return await caches.open(CACHE);
    } catch {
      return undefined;
    }
  }

  async #fetch(file: string): Promise<Response> {
    const response = await fetch(this.#url(file)).catch(() => undefined);
    if (!response?.ok) throw new Unavailable(file);
    return response;
  }

  /** Newest first from the network, else the saved copy. */
  async index(): Promise<Index> {
    const cache = await this.#cache();
    let response: Response | undefined;
    try {
      response = await this.#fetch('index.json');
      await cache?.put(this.#url('index.json'), response.clone()).catch(() => undefined);
    } catch (error) {
      response = await cache?.match(this.#url('index.json'));
      if (!response) throw error;
    }
    const raw = (await response.json()) as Record<string, unknown>;
    if (raw.schema !== this.#game.schema || raw.type !== this.#game.type) throw new Error('Please update the app');
    if (!Number.isInteger(raw.last) || !/^\d{4}-\d\d-\d\d$/.test(String(raw.launch))) throw new Error('Damaged index');
    return { launch: raw.launch as Day, last: raw.last as number };
  }

  /** Published challenges never change, so a saved copy is always right. */
  async challenge(number: number): Promise<Challenge> {
    const cache = await this.#cache();
    const url = this.#url(`${number}.json`);
    let response = await cache?.match(url);
    if (!response) {
      response = await this.#fetch(`${number}.json`);
      await cache?.put(url, response.clone()).catch(() => undefined);
    }
    return parseChallenge(await response.json(), number, this.#game);
  }

  /** Quietly saves today and the days ahead for playing offline. */
  async keepAhead(from: number, last: number): Promise<void> {
    const cache = await this.#cache();
    if (!cache) return;
    for (let n = Math.max(1, from); n <= Math.min(last, from + DAYS_AHEAD); n++) {
      const url = this.#url(`${n}.json`);
      if (await cache.match(url)) continue;
      try {
        await cache.put(url, await this.#fetch(`${n}.json`));
      } catch {
        return; // Offline or out of space. The next visit carries on from here.
      }
    }
  }
}
