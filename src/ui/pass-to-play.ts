import { h } from './dom.ts';

/** Two people taking turns on one device: how they're sitting. */
export const SEATS = { side: 'Side by side', opposite: 'Opposite' };
type Seats = keyof typeof SEATS;
const ABOUT: Record<Seats, string> = {
  side: 'The words always face the same way.',
  opposite: 'The words turn to face whoever’s turn it is.',
};

/** For the start screen. `choice` makes the buttons, and calls back when one is picked. */
export function seating(choice: (changed: () => void) => HTMLElement, seats: () => Seats): HTMLElement {
  const about = h('p', { class: 'fine', 'aria-live': 'polite' }, ABOUT[seats()]);
  return h('div', { class: 'levels' }, choice(() => (about.textContent = ABOUT[seats()])), about);
}

export const passHelp = (): HTMLElement[] => [
  h('p', {}, h('strong', {}, 'Pass to play: '), 'to begin, you roll one die each. The higher goes first and plays both dice. After that, take turns to roll, move and confirm. The points are numbered from the side of whoever’s turn it is.'),
  h('p', {}, 'Sitting side by side, the words always face the same way. Sitting opposite, lay the device flat between you with White at the bottom. The words and buttons turn to face whoever’s turn it is, and the board stays put.'),
];
