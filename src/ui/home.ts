import { headline, isOver } from '../challenges/blot.ts';
import { BLOT, ON_A_ROLL, type Game } from '../challenges/games.ts';
import { Loader } from '../challenges/load.ts';
import { Store, isFinished, type Saved } from '../challenges/store.ts';
import { localDay, numberOn } from '../core/dates.ts';
import { totalScore } from '../core/scoring.ts';
import { Shell, deviceStorage } from './shell.ts';

/** The list of games. The page itself is plain links; this adds how today went. */
export class Home extends Shell {
  #base: string;

  constructor(root: HTMLElement, base: string) {
    super(root);
    this.#base = base;
  }

  async start(): Promise<void> {
    void this.#today(ON_A_ROLL, (saved) => isFinished(saved) && `${totalScore(saved.losses)}/100`);
    void this.#today(BLOT, ({ losses }) => isOver(losses) && headline(losses));
    // Coming back from a game can show the page just as it was left.
    addEventListener('pageshow', (event) => event.persisted && location.reload());
    const day = localDay();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && localDay() !== day) location.reload();
    });
  }

  async #today(game: Game, result: (saved: Saved) => string | false): Promise<void> {
    const loader = new Loader(this.#base, game);
    const index = await loader.index().catch(() => undefined);
    if (!index) return; // The link still works, and the game says what's wrong.
    const today = numberOn(localDay(), index.launch);
    // Saves both games for playing offline, even if only one gets opened.
    void loader.keepAhead(today, index.last);
    const saved = new Store(deviceStorage(), game).load(today);
    const status = document.querySelector(`[data-game="${game.type}"] .status`);
    if (status && saved?.losses.length) status.textContent = result(saved) || 'Carry on';
  }
}
