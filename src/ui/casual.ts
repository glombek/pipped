import { Unavailable } from '../challenges/load.ts';
import type { Named } from '../challenges/games.ts';
import { Keep } from '../challenges/store.ts';
import { localDay } from '../core/dates.ts';
import { Brain, engineFile } from '../engine/brain.ts';
import { randomRolls } from '../game/dice.ts';
import { outcome, position, readMatch, type Match, type Outcome } from '../game/match.ts';
import { betweenGames, champion, following, scoreAfter } from '../game/race.ts';
import { h } from './dom.ts';
import { Shell, brand, button, deviceStorage, header } from './shell.ts';
import { PEOPLE, Table, YOU_AND_COMPUTER, finished, margin, verdict, type Names } from './table.ts';

const LENGTHS = { 1: 'One game', 3: '3 points', 5: '5 points', 7: '7 points' };
const worth = (points: number): string => (points === 1 ? '1 point' : `${points} points`);

/** Games between two people are kept apart from those against the computer, so neither replaces the other. */
const slot = (game: Named, people: boolean): string => `pipped:${game.type}:${people ? 'pass:' : ''}current`;
const twoPeople = (match: Match): boolean => match.level === undefined;

/** The game to carry on with, if there is one. It may have ended, if there's more of its match to play. */
export function unfinished(store: Keep, game: Named, people = false): Match | undefined {
  const match = readMatch(store.read(slot(game, people)));
  const end = match && outcome(position(match));
  return match && twoPeople(match) === people && (!end || betweenGames(match, end)) ? match : undefined;
}

const TUTOR = { off: 'Tutor off', on: 'Tutor on' };

/** Whole games with ordinary random dice, as many as you like, whoever they're against. */
export abstract class Casual extends Shell {
  protected store = new Keep(deviceStorage());
  protected brain: Brain;
  protected game: Named;
  protected key: string;
  #base: string;

  constructor(root: HTMLElement, base: string, game: Named) {
    super(root);
    this.#base = base;
    this.brain = new Brain(base);
    this.game = game;
    this.key = `pipped:${game.type}`;
  }

  async start(): Promise<void> {
    this.home();
    void engineFile(this.#base).catch(() => undefined);
  }

  protected abstract home(): void;
  /** A new game with the choices last made. */
  protected abstract fresh(): Match;
  /** Shown beside the game's name. */
  protected abstract detail(match: Match): string;
  /** Whether this game asks the computer player for anything, apart from the tutor. */
  protected abstract needsBrain(match: Match): boolean;
  /** Whether the players sit across from each other. */
  protected opposite(_match: Match): boolean {
    return false;
  }
  /** Called once, when a game ends. */
  protected ended(_match: Match, _end: Outcome): void {}
  /** Goes under the board once a game has ended, above the dice. */
  protected abstract after(match: Match, end: Outcome): (Node | false | undefined)[];

  /** What White and Red are called once a game has ended. */
  protected names(match: Match): Names {
    return twoPeople(match) ? PEOPLE : YOU_AND_COMPUTER;
  }

  /** Buttons to pick one of a few settings, remembered on the device. */
  protected choice<T extends string>(name: string, label: string, options: Record<T, string>, usual: T, changed: () => void = () => undefined): HTMLElement {
    const buttons = Object.entries<string>(options).map(([value, text]) => {
      const el = h('button', { type: 'button', onclick: () => {
        this.store.write(`${this.key}:${name}`, value);
        press();
        changed();
      } }, text);
      return [value, el] as const;
    });
    const press = () => buttons.forEach(([value, el]) => el.setAttribute('aria-pressed', String(value === this.chosen(name, options, usual))));
    press();
    return h('div', { class: 'tabs', role: 'group', 'aria-label': label }, ...buttons.map(([, el]) => el));
  }

  protected chosen<T extends string>(name: string, options: Record<T, string>, usual: T): T {
    const saved = this.store.read(`${this.key}:${name}`);
    return saved !== null && Object.hasOwn(options, saved) ? (saved as T) : usual;
  }

  /** Picks one game or a match, for the start screen. */
  protected lengths(): HTMLElement {
    return h('div', { class: 'lengths' }, this.choice('length', 'How long to play', LENGTHS, '1'));
  }

  /** The length last picked, for `begin`. */
  protected get length(): Pick<Match, 'race'> {
    const to = Number(this.chosen('length', LENGTHS, '1'));
    return to > 1 ? { race: { to, before: [0, 0] } } : {};
  }

  /** How matches work, for the help. */
  protected matchHelp(): HTMLElement {
    return h('p', {}, 'Play one game, or a match to 3, 5 or 7 points. A win is worth 1 point. A gammon is worth 2: that’s when the loser hasn’t borne off a single checker. It’s a backgammon, worth 3, if they also have one on the bar or in the winner’s home. There’s no doubling cube, so no Crawford rule either. Just keep winning games.');
  }

  /** Goes back to a game, or to the score if it had ended. */
  protected carryOn(match: Match): void {
    if (outcome(position(match))) this.#result(match);
    else void this.play(match);
  }

  /** The button for the next game of a match, or for another go once it's all over. */
  protected again(match: Match, end: Outcome): HTMLElement {
    return button(betweenGames(match, end) ? 'Next game' : 'Play again', () => void this.play(following(match, end, localDay())));
  }

  /** The game's detail, with the score if it's a match. */
  #scored(match: Match): string | HTMLElement {
    const { race } = match;
    return race ? h('span', { class: 'race' }, `${this.detail(match)} · `, h('span', {}, `${race.before.join('–')} to ${race.to}`)) : this.detail(match);
  }

  /** What a finished game means, and the score if it's part of a match. */
  #ending(match: Match, end: Outcome): HTMLElement {
    const { race } = match;
    const names = this.names(match);
    if (!race) return h('div', { class: 'ending' }, h('h1', {}, verdict(end, names)), h('p', { class: 'say' }, margin(end, names)));
    const over = champion(race, end) !== undefined;
    const [white, red] = scoreAfter(race, end);
    const side = (name: string, points: number) => h('span', {}, `${name} `, h('strong', {}, String(points)));
    return h('div', { class: 'ending' },
      h('h1', {}, over ? verdict(end, names, 'match') : verdict(end, names)),
      h('p', { class: 'say' }, over
        ? `The last game was worth ${worth(end.points)}${['', ', for a gammon', ', for a backgammon'][end.points - 1]}.`
        : `${margin(end, names)} That’s ${worth(end.points)}.`),
      h('p', { class: 'pips tally' }, side(names[0], white), ' ', h('span', {}, over ? 'Final' : `First to ${race.to}`), ' ', side(names[1], red)));
  }

  /** Turns the tutor on or off for the next game. */
  protected tutorChoice(note: string): HTMLElement {
    const says = h('p', { class: 'fine', 'aria-live': 'polite' });
    const changed = () => (says.textContent = this.tutored.tutor ? note : '');
    changed();
    return h('div', { class: 'levels' }, this.choice('tutor', 'Tutor', TUTOR, 'off', changed), says);
  }

  /** For `begin`, from the choice last made. */
  protected get tutored(): Pick<Match, 'tutor'> {
    return this.chosen<keyof typeof TUTOR>('tutor', TUTOR, 'off') === 'on' ? { tutor: true } : {};
  }

  protected tutorHelp = () =>
    h('p', {}, 'Turn on the tutor to have each move checked before it’s final. It stops you at blunders, so you can try again, see the best move or play it anyway. Hint shows the best move for your roll. It judges by points as well as wins: a gammon, winning before the other side has borne off a checker, counts double.');

  protected async play(match: Match): Promise<void> {
    const helper = match.level ? 'computer player' : 'tutor';
    try {
      if ((match.tutor || this.needsBrain(match)) && !(await this.patiently(this.brain.ready(), `Getting the ${helper} ready.`))) return;
      const save = () => {
        this.store.write(slot(this.game, twoPeople(match)), JSON.stringify(match));
        const end = match.ends.length === match.rolls.length && outcome(position(match));
        if (end) this.ended(match, end);
      };
      const table = new Table(match, randomRolls, this.brain, save, this.game.name, this.#scored(match), this.opposite(match));
      const screen = this.show('play', ...table.parts);
      if (await table.run(() => screen !== this.screen)) this.#result(match);
    } catch (error) {
      const offline = error instanceof Unavailable;
      this.show(
        'message',
        brand(),
        h('h1', {}, offline ? 'You’re offline' : 'Something went wrong'),
        h('p', {}, offline
          ? `The ${helper} isn’t saved on your device yet. Connect to the internet once and you can play offline from then on.`
          : error instanceof Error ? `${error.message}.` : 'Please try again.'),
        button('Try again', () => void this.play(match)),
      );
    }
  }

  #result(match: Match): void {
    const end = outcome(position(match))!;
    const { board, dice } = finished(match, this.names(match));
    this.show(
      'review',
      h('div', { class: 'head' }, header(this.game.name, this.detail(match)),
        this.#ending(match, end)),
      board,
      h('div', { class: 'below' }, ...this.after(match, end).filter((c): c is Node => c instanceof Node), dice),
    );
  }
}
