import { Unavailable } from '../challenges/load.ts';
import type { Named } from '../challenges/games.ts';
import { Keep } from '../challenges/store.ts';
import { localDay } from '../core/dates.ts';
import { Brain, engineFile } from '../engine/brain.ts';
import { randomRolls } from '../game/dice.ts';
import { crawford } from '../game/cube.ts';
import { pointsOf, readMatch, result, type Match, type Outcome } from '../game/match.ts';
import { betweenGames, champion, crawfordNext, following, scoreAfter } from '../game/race.ts';
import { points } from './cube.ts';
import { h } from './dom.ts';
import { Shell, brand, button, deviceStorage, header } from './shell.ts';
import { PEOPLE, Table, YOU_AND_COMPUTER, finished, margin, verdict, type Names } from './table.ts';

const LENGTHS = { 1: 'One game', 3: '3 points', 5: '5 points', 7: '7 points' };

/** Games between two people are kept apart from those against the computer, so neither replaces the other. */
const slot = (game: Named, people: boolean): string => `pipped:${game.type}:${people ? 'pass:' : ''}current`;
const twoPeople = (match: Match): boolean => match.level === undefined;

/** The game to carry on with, if there is one. It may have ended, if there's more of its match to play. */
export function unfinished(store: Keep, game: Named, people = false): Match | undefined {
  const match = readMatch(store.read(slot(game, people)));
  const end = match && result(match);
  return match && twoPeople(match) === people && (!end || betweenGames(match, end)) ? match : undefined;
}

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
  /** Whether this game asks the computer player for its moves. */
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
    return h('p', {}, 'Play one game, or a match to 3, 5 or 7 points. A win is worth 1 point. A gammon is worth 2: that’s when the loser hasn’t borne off a single checker. It’s a backgammon, worth 3, if they also have one on the bar or in the winner’s home. Just keep winning games.');
  }

  /** Turns the doubling cube on or off for the next game. */
  protected doubling(): HTMLElement {
    const el = h('button', { type: 'button', class: 'wide switch', role: 'switch', onclick: () => {
      this.store.write(`${this.key}:cube`, this.cubed.cube ? 'off' : 'on');
      show();
    } }, 'Doubling cube');
    const show = () => el.setAttribute('aria-checked', String(!!this.cubed.cube));
    show();
    return el;
  }

  protected get cubed(): Pick<Match, 'cube'> {
    return this.store.read(`${this.key}:cube`) === 'on' ? { cube: { doubles: [] } } : {};
  }

  protected cubeHelp = (): HTMLElement[] => [
    h('p', {}, h('strong', {}, 'Doubling cube: '), 'with this on, you can offer to double what the game is worth, before you roll. The other side can take, and play on for twice as much, or drop, and lose what it was worth before. Whoever takes gets the cube, and only they can double next. A gammon still counts double and a backgammon three times, on top of the cube.'),
    h('p', {}, 'In a match, there’s no doubling in the first game after someone gets within 1 point of winning. That’s the Crawford rule. It’s back for any games after that.'),
    h('p', {}, 'With the tutor on, it says when to double, when you’re too good to, and whether to take or drop, and why. If it says nothing, just roll. It takes the score of a match into account.'),
  ];

  /** Goes back to a game, or to the score if it had ended. */
  protected carryOn(match: Match): void {
    if (result(match)) this.#result(match);
    else void this.play(match);
  }

  /** The button for the next game of a match, or for another go once it's all over. */
  protected again(match: Match, end: Outcome): HTMLElement {
    return button(betweenGames(match, end) ? 'Next game' : 'Play again', () => void this.play(following(match, end, localDay())));
  }

  /** The game's detail, with the score if it's a match. */
  #scored(match: Match): string | HTMLElement {
    const { race } = match;
    return race ? h('span', { class: 'race' }, `${crawford(match) ? 'Crawford' : this.detail(match)} · `, h('span', {}, `${race.before.join('–')} to ${race.to}`)) : this.detail(match);
  }

  /** What a finished game means, and the score if it's part of a match. */
  #ending(match: Match, end: Outcome): HTMLElement {
    const { race } = match;
    const names = this.names(match);
    const { cube = 1 } = end;
    const doubled = cube > 1 ? `With the cube on ${cube}, that’s` : 'That’s';
    if (!race) return h('div', { class: 'ending' }, h('h1', {}, verdict(end, names)), h('p', { class: 'say' }, `${margin(end, names)}${cube > 1 ? ` ${doubled} ${points(pointsOf(end))}.` : ''}`));
    const over = champion(race, end) !== undefined;
    const [white, red] = scoreAfter(race, end);
    const side = (name: string, points: number) => h('span', {}, `${name} `, h('strong', {}, String(points)));
    return h('div', { class: 'ending' },
      h('h1', {}, over ? verdict(end, names, 'match') : verdict(end, names)),
      h('p', { class: 'say' }, over
        ? `The last game was worth ${points(pointsOf(end))}${['', ', for a gammon', ', for a backgammon'][end.points - 1]}${cube > 1 ? ` with the cube on ${cube}` : ''}.`
        : `${margin(end, names)} ${doubled} ${points(pointsOf(end))}.${crawfordNext(match, end) ? ' No doubling in the next game: it’s the Crawford game.' : ''}`),
      h('p', { class: 'pips tally' }, side(names[0], white), ' ', h('span', {}, over ? 'Final' : `First to ${race.to}`), ' ', side(names[1], red)));
  }

  /** Whether a new game against the computer starts with the tutor, from when it was last turned on or off. */
  protected get tutored(): Pick<Match, 'tutor'> {
    return this.store.read(`${this.key}:tutor`) === 'on' ? { tutor: [1] } : {};
  }

  protected tutorHelp = () =>
    h('p', {}, 'During your turn, you can switch on the tutor to have your moves checked before they’re final. In Pass to play, each player has their own switch. It stops you at blunders, so you can try again, see the best move or play it anyway. Hint shows the best move for your roll. It judges by points as well as wins: a gammon, winning before the other side has borne off a checker, counts double.');

  protected async play(match: Match): Promise<void> {
    try {
      if (this.needsBrain(match) && !(await this.patiently(this.brain.ready(), 'Getting the computer player ready.'))) return;
      const save = () => {
        this.store.write(slot(this.game, twoPeople(match)), JSON.stringify(match));
        const end = match.ends.length === match.rolls.length && result(match);
        if (end) this.ended(match, end);
      };
      const table = new Table(match, randomRolls, this.brain, save, this.game.name, this.#scored(match), {
        opposite: this.opposite(match),
        // Two people may be different people next time.
        tutor: (on) => match.level && this.store.write(`${this.key}:tutor`, on ? 'on' : 'off'),
      });
      const screen = this.show('play', ...table.parts);
      if (await table.run(() => screen !== this.screen)) this.#result(match);
    } catch (error) {
      const offline = error instanceof Unavailable;
      this.show(
        'message',
        brand(),
        h('h1', {}, offline ? 'You’re offline' : 'Something went wrong'),
        h('p', {}, offline
          ? 'The computer player isn’t saved on your device yet. Connect to the internet once and you can play offline from then on.'
          : error instanceof Error ? `${error.message}.` : 'Please try again.'),
        button('Try again', () => void this.play(match)),
      );
    }
  }

  #result(match: Match): void {
    const end = result(match)!;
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
