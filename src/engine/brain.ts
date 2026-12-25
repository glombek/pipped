import { Unavailable } from '../challenges/load.ts';
import type { Dice } from '../core/rules.ts';
import type { Stake } from '../game/cube.ts';
import type { Advice } from './cube.ts';
import { FILE } from './net.ts';
import type { Level } from './player.ts';
import type { Way } from './tutor.ts';
import type { Answer, Ask, Kind, Questions } from './worker.ts';

/** Kept apart from the app's own files, so updating the app doesn't download it again. */
const CACHE = 'pipped-engine-v1';

/** The networks, saved on the device the first time. */
export async function engineFile(base: string): Promise<ArrayBuffer> {
  const url = new URL(base + FILE, location.href).href;
  const cache = await caches.open(CACHE).catch(() => undefined);
  const saved = await cache?.match(url).catch(() => undefined);
  if (saved) return saved.arrayBuffer();
  const response = await fetch(url).catch(() => undefined);
  if (!response?.ok) throw new Unavailable(FILE);
  await cache?.put(url, response.clone()).catch(() => undefined);
  return response.arrayBuffer();
}

/** The computer player, thinking in the background so the board never freezes. */
export class Brain {
  #base: string;
  #worker: Promise<Worker> | undefined;
  #waiting = new Map<number, { resolve: (answer: Answer['answer']) => void; reject: (error: Error) => void }>();
  #asked = 0;

  constructor(base: string) {
    this.#base = base;
  }

  /** Fails with `Unavailable` if the engine isn't saved and can't be downloaded. */
  async ready(): Promise<void> {
    this.#worker ??= this.#start();
    try {
      await this.#worker;
    } catch (error) {
      this.#worker = undefined;
      throw error;
    }
  }

  async #start(): Promise<Worker> {
    const file = await engineFile(this.#base);
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
      this.#waiting.get(data.id)?.resolve(data.answer);
      this.#waiting.delete(data.id);
    });
    worker.addEventListener('error', () => {
      worker.terminate();
      this.#worker = undefined;
      for (const { reject } of this.#waiting.values()) reject(new Error('The computer player stopped working'));
      this.#waiting.clear();
    });
    worker.postMessage(file, [file]);
    return worker;
  }

  /** The computer's turn, with positions from its own side. */
  choose = (position: string, dice: Dice, level: Level, chance: number): Promise<string> => this.#ask('move', { position, dice, level, chance });

  /** The best ways to play a roll, best first, from the mover's own side. */
  leading = (position: string, dice: Dice): Promise<Way[]> => this.#ask('leading', { position, dice });

  /** How good one way of playing is, from the mover's own side. */
  look = (end: string): Promise<Way> => this.#ask('look', { end });

  /** Whether to double and whether to accept, from the side of whoever might double, before they roll. */
  cube = (position: string, stake: Stake): Promise<Advice> => this.#ask('cube', { position, stake });

  async #ask<K extends Kind>(kind: K, question: Questions[K][0]): Promise<Questions[K][1]> {
    await this.ready();
    const worker = await this.#worker!;
    const id = ++this.#asked;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve: resolve as (answer: Answer['answer']) => void, reject });
      worker.postMessage({ id, kind, ...question } as Ask);
    });
  }
}
