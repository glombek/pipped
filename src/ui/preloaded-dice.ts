import { LAUNCH, PRELOADED_DICE as GAME } from '../challenges/games.ts';
import type { SharedResult } from '../challenges/share.ts';
import { Keep } from '../challenges/store.ts';
import { localDay } from '../core/dates.ts';
import { Brain, engineFile } from '../engine/brain.ts';
import { decodeGame, headline, levelFor, rating, rollsFor, shareGame, unpack } from '../game/preloaded-dice.ts';
import { LEVELS } from '../engine/player.ts';
import { begin, outcome, position, readMatch, type Match, type Outcome } from '../game/match.ts';
import { Daily } from './daily.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { brand, button, deviceStorage, header, sharing, tapping } from './shell.ts';
import { Table, finished, margin, verdict } from './table.ts';

const detail = (number: number, { level }: Match): string => `#${number} · ${LEVELS[level].label}`;

export const matchKey = (number: number): string => `pipped:${GAME.type}:${number}`;

/** A whole game a day against the computer. Everyone gets the same rolls, turn by turn. */
export class PreloadedDice extends Daily {
  protected readonly noun = 'game';
  #store = new Keep(deviceStorage());
  #brain: Brain;

  constructor(root: HTMLElement, base: string) {
    super(root, base, GAME, {
      index: async () => ({ launch: LAUNCH, last: Infinity }),
      // The rolls are worked out from the number, so the computer player is all there is to save.
      keepAhead: () => engineFile(base).then(() => undefined, () => undefined),
    });
    this.#brain = new Brain(base);
  }

  protected read = decodeGame;

  protected override get missing(): string {
    return 'The computer player isn’t saved on your device yet. Connect to the internet once and you can play offline from then on.';
  }

  #load = (number: number): Match | undefined => readMatch(this.#store.read(matchKey(number)));

  protected status(number: number): Node | 'begun' | undefined {
    const match = this.#load(number);
    const end = match && outcome(position(match));
    return end ? h('span', {}, headline(end)) : match && 'begun';
  }

  protected enter(number: number): void {
    const match = this.#load(number);
    const friend = this.friend?.number === number ? this.friend.result : undefined;
    const end = match && outcome(position(match));
    if (end) return friend ? this.#versus(number, end, friend) : this.#result(number, match, end);
    const lead = friend
      ? [h('strong', {}, friend.name || 'A friend'), ' has challenged you to a game of backgammon. You get the same rolls they did, then see who did better.']
      : [`A regular game of backgammon against the computer. ${number === this.today ? 'Everyone gets the same rolls today, so it’s all in how you play them.' : `Everyone gets the same rolls. ${this.dated(number)}`}`];
    this.show(
      'start',
      draw.preloadedArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, GAME.name)),
        h('p', { class: 'lead' }, ...lead),
        h('p', {}, 'Computer: ', h('strong', {}, LEVELS[match?.level ?? levelFor(number)].label)),
        h('div', { class: 'actions' },
          button(`${match ? 'Carry on with' : 'Play'} game #${number}`, () => void this.#play(number)),
          button('How it works', () => this.#help(number), 'quiet'),
          button('All games', () => this.history(), 'quiet'))),
    );
  }

  #help(number: number): void {
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'You play White, moving from the 24 point down to 1 and then off the board. The first to bear off all 15 checkers wins.'),
      tapping(),
      h('p', {}, 'The day’s dice are rolled in advance, fairly, for you and for the computer. Everyone gets the same ones. Your tenth roll is the same as everyone else’s tenth. What changes is where the checkers are when it comes.'),
      h('p', {}, 'If the loser hasn’t borne off a checker it’s a gammon, worth double. If they also still have one on the bar or in the winner’s home, it’s a backgammon, worth three times. Between friends, the better result wins, then the bigger lead in pips.'),
      h('p', { class: 'fine' }, 'The computer’s level changes from day to day, and is the same for everyone: usually Medium, sometimes Easy, and now and then Hard. They’re the same levels as in Free play. It never knows the rolls to come. It uses wildbg’s neural networks, on your device.'),
      button('Back', () => this.home(number)),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  async #play(number: number): Promise<void> {
    const start = this.screen;
    this.busy = true;
    try {
      await this.#brain.ready();
      if (start !== this.screen) return;
      void navigator.storage?.persist?.().catch(() => undefined);
      const match = this.#load(number) ?? begin(levelFor(number), localDay());
      const save = () => this.#store.write(matchKey(number), JSON.stringify(match));
      const table = new Table(match, rollsFor(number), this.#brain, save, GAME.name, detail(number, match));
      const screen = this.show('play', ...table.parts);
      if (await table.run(() => screen !== this.screen)) this.enter(number);
    } catch (error) {
      this.problem(error, () => void this.#play(number));
    }
  }

  #result(number: number, match: Match, end: Outcome): void {
    const { board, dice } = finished(match);
    this.show(
      'review',
      h('div', { class: 'head' }, header(GAME.name, detail(number, match)),
        h('div', { class: 'ending' }, h('h1', {}, verdict(end)), h('p', { class: 'say' }, margin(end)))),
      board,
      h('div', { class: 'below' },
        this.#sharing(number, end, 'Share result'),
        dice,
        button('How it works', () => this.#help(number), 'quiet'),
        button('All games', () => this.history(), 'quiet')),
    );
  }

  #versus(number: number, mine: Outcome, friend: SharedResult): void {
    const theirs = unpack(friend)!;
    const gap = rating(mine) - rating(theirs);
    const who = friend.name || 'Your friend';
    const at = `the same rolls, #${number}`;
    const [title, detail] =
      gap < 0 ? ['You’ve been pipped!', `${who} did better with ${at}.`]
      : gap > 0 ? ['You pipped them!', `You did better than ${friend.name || 'your friend'} with ${at}.`]
      : ['Neck and neck', `You and ${friend.name || 'your friend'} finished level with ${at}.`];
    const row = (name: string, end: Outcome) =>
      h('div', { class: 'player rival' },
        h('div', {}, h('strong', {}, name), h('p', {}, headline(end))),
        h('div', { class: 'marks tries' }, ...Array.from({ length: end.points }, () => draw.mark(end.winner === 1 ? 'best' : 'blunder'))));
    this.show(
      'versus',
      draw.pippedArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, title!), h('p', { class: 'lead' }, detail!)),
        row(who, theirs),
        row('You', mine),
        this.#sharing(number, mine, 'Send yours back'),
        button('Your full result', () => {
          this.friend = undefined;
          this.enter(number);
        }, 'quiet')),
    );
  }

  #sharing = (number: number, end: Outcome, text: string) =>
    sharing(this.#store, text, (name) => shareGame(number, end, name, this.page));
}
