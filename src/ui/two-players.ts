import { TWO_PLAYERS } from '../challenges/games.ts';
import { localDay } from '../core/dates.ts';
import { begin, type Match } from '../game/match.ts';
import { Casual } from './casual.ts';
import { h } from './dom.ts';
import * as draw from './drawings.ts';
import { brand, button, tapping } from './shell.ts';

const SEATS = { side: 'Side by side', opposite: 'Opposite' };
const ABOUT: Record<keyof typeof SEATS, string> = {
  side: 'The words always face the same way.',
  opposite: 'The words and buttons turn to face whoever’s turn it is.',
};

/** Two people taking turns on one device. */
export class TwoPlayers extends Casual {
  protected override names: [string, string] = ['White', 'Red'];

  constructor(root: HTMLElement, base: string) {
    super(root, base, TWO_PLAYERS);
  }

  get #seats(): keyof typeof SEATS {
    return this.chosen('seats', SEATS, 'side');
  }

  protected fresh = (): Match => begin(undefined, localDay());
  protected detail = (): string => '';
  protected needsBrain = (match: Match): boolean => !!match.tutor;
  protected override opposite(): boolean {
    return this.#seats === 'opposite';
  }

  protected home(): void {
    const { current } = this;
    const about = h('p', { class: 'fine', 'aria-live': 'polite' });
    const explain = () => (about.textContent = ABOUT[this.#seats]);
    explain();
    this.show(
      'start',
      draw.twoArt(),
      h('div', { class: 'panel' },
        h('div', {}, brand(), h('h1', {}, this.game.name)),
        h('p', { class: 'lead' }, 'A game with someone in the same room, on one device.'),
        current && button('Carry on with your game', () => void this.play(current)),
        h('div', { class: 'levels' }, this.choice('seats', 'How you’re sitting', SEATS, 'side', explain), about),
        h('div', { class: 'actions' },
          button(current ? 'Start again' : 'Play', () => void this.play(this.fresh()), current ? 'second' : 'main'),
          button('How it works', () => this.#help(), 'quiet'))),
    );
  }

  #help(): void {
    this.show(
      'text',
      brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'White and Red go round the board in opposite directions, each moving from their own 24 point down to 1 and then off. The points are numbered from the side of whoever’s turn it is. The first to bear off all 15 checkers wins.'),
      h('p', {}, 'To begin, you roll one die each. The higher goes first and plays both dice. After that, take turns to roll, move and confirm.'),
      tapping(),
      h('p', {}, h('strong', {}, 'Side by side: '), 'the words always face the same way. You can pass the device to and fro.'),
      h('p', {}, h('strong', {}, 'Opposite: '), 'lay the device flat between you, with White at the bottom. The words and buttons turn to face whoever’s turn it is, and the board stays put.'),
      h('p', {}, 'The dice come from your device’s own source of randomness. After the game you can look back at every roll.'),
      h('p', { class: 'fine' }, 'Your game is saved after every roll and every turn, and works offline.'),
      button('Back', () => this.home()),
    );
  }

  protected after(): Node[] {
    return [
      button('Play again', () => void this.play(this.fresh())),
      button('Change how you sit', () => this.home(), 'second'),
    ];
  }
}
