import { headline, isOver } from '../challenges/blot.ts';
import { BEAR_OFF, BLOT, FREE_PLAY, LAUNCH, PRELOADED_DICE, ON_A_ROLL, type Game } from '../challenges/games.ts';
import { Loader } from '../challenges/load.ts';
import { Keep, Store, isFinished, type Saved } from '../challenges/store.ts';
import { localDay, numberOn } from '../core/dates.ts';
import { totalScore } from '../core/scoring.ts';
import { engineFile } from '../engine/brain.ts';
import { outcome, position, readMatch } from '../game/match.ts';
import { unfinished } from './casual.ts';
import { matchKey } from '../game/preloaded-dice.ts';
import { DAILY, dayResults } from '../game/today.ts';
import { h } from './dom.ts';
import { tickIcon } from './drawings.ts';
import { Shell, deviceStorage, shareAll } from './shell.ts';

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
    void this.#today(BEAR_OFF, (saved) => isFinished(saved, BEAR_OFF) && `${BEAR_OFF.scoring.totalScore(saved.losses)}/100`);
    const keep = new Keep(deviceStorage());
    const number = numberOn(localDay(), LAUNCH);
    const match = readMatch(keep.read(matchKey(number)));
    const end = match && outcome(position(match));
    if (match) this.#say(PRELOADED_DICE.type, end ? (end.winner === 1 ? 'Won' : 'Lost') : 'Carry on');
    if (unfinished(keep, FREE_PLAY) || unfinished(keep, FREE_PLAY, true)) this.#say(FREE_PLAY.type, 'Carry on');
    const results = dayResults(deviceStorage(), number);
    DAILY.forEach(({ type }, i) => results[i] && this.#tick(type));
    const all = shareAll(keep, number, results);
    if (all) document.querySelector('.fine')!.before(all);
    // The computer player, for later. Under a megabyte, but not everyone wants that now.
    if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) void engineFile(this.#base).catch(() => undefined);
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
    // Saves every game for playing offline, even if only one gets opened.
    void loader.keepAhead(today, index.last);
    const saved = new Store(deviceStorage(), game).load(today);
    if (saved?.losses.length) this.#say(game.type, result(saved) || 'Carry on');
  }

  /** Finished today, so the Daily tab becomes a tick. */
  #tick(type: string): void {
    const tab = document.querySelector(`[data-game="${type}"] .daily`)!;
    tab.classList.add('done');
    tab.replaceChildren(h('span', { class: 'sr-only' }, 'Finished'), tickIcon());
  }

  #say(type: string, words: string): void {
    document.querySelector(`[data-game="${type}"] .status`)!.textContent = words;
  }
}
