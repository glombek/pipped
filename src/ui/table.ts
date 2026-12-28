import { notation } from '../core/notation.ts';
import { OFF, encode, flip, off, decode, type Position, type Side } from '../core/position.ts';
import { Turn, findPlay, type Dice, type Step } from '../core/rules.ts';
import type { Brain } from '../engine/brain.ts';
import { decide, type Advice, type Answering, type Doubling } from '../engine/cube.ts';
import { crawford, cubeOf, justTaken, mayDouble, offered, stakeOf } from '../game/cube.ts';
import type { Rolls } from '../game/dice.ts';
import { START, countDice, position, result, sideAt, type Match, type Outcome } from '../game/match.ts';
import { Board } from './board.ts';
import { answeringTip, doublingTip, objection, points } from './cube.ts';
import { h, wait } from './dom.ts';
import { Mover, endpoints } from './mover.ts';
import { button, header } from './shell.ts';
import { Tutor } from './tutor.ts';

const PAUSE = 700;
/** Said the usual way, higher die first. */
const said = ([a, b]: Dice): string => `${Math.max(a, b)}-${Math.min(a, b)}`;

const named = (side: Side, names: Names): string => names[side === 1 ? 0 : 1];
/** For headings and lists. */
const short = (name: string): string => name.replace(/^The (.)/, (_, c: string) => c.toUpperCase());

/** Plays a whole game from wherever it was left, against the computer or between two people. */
export class Table {
  /** For the `play` screen. */
  readonly parts: HTMLElement[];
  #match: Match;
  #rolls: Rolls;
  #brain: Brain;
  #save: () => void;
  /** Two people, so Red's turns work like White's. */
  #people: boolean;
  /** Sitting across from each other, so the words turn to face whoever's turn it is. */
  #opposite: boolean;
  #mover: Mover;
  #answer: (end: string) => void = () => undefined;
  #tutor: Tutor | undefined;
  #title = h('h1', { tabindex: '-1' });
  #panel = h('div', { class: 'below' });
  /** Once checkers can come off, there's room for them until the end. */
  #tray = false;

  /** With `tutor`, players can have their moves checked. It's told when someone turns that on or off. */
  constructor(match: Match, rolls: Rolls, brain: Brain, save: () => void, name: string, detail: string | Node, { opposite = false, tutor }: { opposite?: boolean; tutor?: (on: boolean) => void } = {}) {
    this.#match = match;
    this.#rolls = rolls;
    this.#brain = brain;
    this.#save = save;
    this.#people = match.level === undefined;
    this.#opposite = opposite;
    this.#mover = new Mover((end) => this.#answer(end), this.#people ? PEOPLE : undefined);
    const prompt = h('div', { class: 'prompt' }, this.#title, this.#mover.say);
    if (tutor) {
      this.#tutor = new Tutor(brain, this.#mover, prompt, this.#panel, {
        turned: (side, on) => {
          const others = (match.tutor ?? []).filter((s) => s !== side);
          match.tutor = on ? [...others, side] : others;
          save();
          tutor(on);
        },
        helped: () => {
          match.helped = true;
          save();
        },
      });
    }
    this.parts = [h('div', { class: 'head' }, header(name, detail), prompt), this.#mover.board.el, this.#panel];
    for (const words of this.#words) words.classList.toggle('opposite', opposite);
  }

  get #words(): HTMLElement[] {
    return [this.parts[0]!, this.#panel];
  }

  /** Hands a turn to one of two people. */
  #hand(side: Side): void {
    const turned = this.#opposite && side === -1;
    this.#mover.face(side, turned);
    for (const words of this.#words) words.classList.toggle('turned', turned);
    this.#title.textContent = `${named(side, PEOPLE)}’s turn`;
  }

  /** Shows whether the tutor is on for whoever's turn it is. The computer doesn't need one. */
  #offer(side?: Side): void {
    this.#tutor?.offer(side, side !== undefined && !!this.#match.tutor?.includes(side));
  }

  /** The cube where it belongs, or being offered. There's none in a game without doubling. */
  #showCube(): void {
    const match = this.#match;
    if (!match.cube || crawford(match)) return;
    const cube = cubeOf(match);
    this.#mover.board.cube(offered(match) ? { value: 2 * cube.value, offered: true } : cube);
  }

  /** A quiet board, while someone decides something other than a move. */
  #still(at: Position, side: Side): void {
    const { board } = this.#mover;
    this.#tray ||= off(at, 1) + off(at, -1) > 0;
    board.set(at, this.#tray);
    board.dice();
    board.choose({ actions: new Map() });
    this.#mover.stop(this.#people && side === -1 ? flip(at) : at);
  }

  #ask(...choices: HTMLElement[]): void {
    this.#panel.replaceChildren(this.#mover.controls[0]!, choices.length > 1 ? h('div', { class: 'pair even' }, ...choices) : choices[0]!);
    if (document.activeElement === document.body) this.#title.focus({ preventScroll: true });
  }

  /** What the engine makes of the cube, from the side of whoever is about to roll. */
  #judge(at: Position, side: Side) {
    return this.#brain.cube(encode(side === 1 ? at : flip(at)), stakeOf(this.#match));
  }

  /** People throw their own dice, so nobody misses a roll while the last move is still sinking in, or their chance to double. */
  #throw(at: Position, turn: number, news: string): Promise<Doubling> {
    const { say } = this.#mover;
    const side = turn > 0 ? sideAt(this.#match, turn) : undefined;
    const may = mayDouble(this.#match);
    if (side && this.#people) this.#hand(side);
    else this.#title.textContent = side ? 'Your turn' : 'Who starts?';
    if (side) this.#offer(side);
    this.#still(at, side ?? 1);
    say.textContent = side ? `${news}Roll when you’re ready${this.#people ? `, ${named(side, PEOPLE)}` : ''}${may ? ', or double first' : ''}.` : 'One die each. The higher goes first, and plays both.';
    return new Promise((choose) => {
      if (!side || !may) return this.#ask(button('Roll', () => choose('roll')));
      const stake = stakeOf(this.#match);
      const them = this.#people ? named(-side as Side, PEOPLE) : 'the computer';
      const labels = { double: `Double to ${2 * stake.value}`, roll: 'Roll' };
      const press = this.#tutor?.consider<Advice, Doubling>(
        {
          advice: () => this.#judge(at, side),
          tip: (advice) => doublingTip(advice, stake, them),
          wrong: (advice, choice) => (choice === 'double' ? objection(advice, stake, them) : undefined),
          labels,
          value: 2 * stake.value,
        },
        choose,
      ) ?? choose;
      this.#ask(button(labels.double, () => press('double'), 'second'), button(labels.roll, () => press('roll')));
    });
  }

  /** The other side's answer to a double. */
  async #reply(at: Position, side: Side): Promise<Answering> {
    const { say } = this.#mover;
    const other = -side as Side;
    const stake = stakeOf(this.#match);
    const [now, then] = [points(stake.value), 2 * stake.value];
    if (other === 1 || this.#people) {
      if (this.#people) this.#hand(other);
      this.#title.textContent = this.#people ? `${named(side, PEOPLE)} doubles` : 'Computer doubles';
      this.#offer(other);
      this.#still(at, other);
      say.textContent = `${this.#people ? `${named(other, PEOPLE)}, take` : 'Take'} it and play for ${then}, or drop it and lose ${now}.`;
      return new Promise((choose) => {
        const labels = { drop: 'Drop', take: 'Take' };
        const press = this.#tutor?.consider<Advice, Answering>({ advice: () => this.#judge(at, side), tip: (advice) => answeringTip(advice, stake), labels, value: then }, choose) ?? choose;
        this.#ask(button(labels.drop, () => press('drop'), 'second'), button(labels.take, () => press('take')));
      });
    }
    this.#title.textContent = 'You doubled';
    this.#offer();
    this.#still(at, side);
    this.#panel.replaceChildren(...this.#mover.controls);
    say.textContent = 'The computer is deciding.';
    const [advice] = await Promise.all([this.#judge(at, side), wait(PAUSE)]);
    const takes = decide(advice, 'take', this.#match.level!, this.#rolls.chance(this.#match.ends.length));
    if (!takes) {
      say.textContent = 'The computer drops.';
      await wait(2 * PAUSE);
    }
    return takes ? 'take' : 'drop';
  }

  /** Whether to double before this turn's roll. People also get their Roll button here. */
  async #before(at: Position, turn: number, news: string): Promise<Doubling> {
    const match = this.#match;
    const may = mayDouble(match);
    if (turn === 0 ? this.#people : sideAt(match, turn) === 1 || this.#people) {
      return this.#people || may || justTaken(match) ? this.#throw(at, turn, news) : 'roll';
    }
    if (!may) return 'roll';
    this.#title.textContent = 'Computer’s turn';
    this.#offer();
    this.#still(at, -1);
    this.#panel.replaceChildren(...this.#mover.controls);
    this.#mover.say.textContent = '';
    return decide(await this.#judge(at, -1), 'double', match.level!, this.#rolls.chance(turn)) ? 'double' : 'roll';
  }

  /** True once the game is over, or false if the player left. */
  async run(gone: () => boolean): Promise<boolean> {
    const match = this.#match;
    let news = '';
    for (;;) {
      const at = position(match);
      if (result(match)) return true;
      const turn = match.ends.length;
      this.#showCube();
      const double = offered(match);
      if (double) {
        const side = sideAt(match, turn);
        const answer = await this.#reply(at, side);
        if (gone()) return false;
        double.taken = answer === 'take';
        this.#save();
        news = side === 1 || this.#people ? `${this.#people ? named(-side as Side, PEOPLE) : 'The computer'} takes. ` : '';
        continue;
      }
      if (match.rolls.length === turn) {
        const choice = await this.#before(at, turn, news);
        if (gone()) return false;
        if (choice === 'double') {
          match.cube!.doubles.push({ turn });
          this.#save();
          continue;
        }
        // They've read it by now.
        if (this.#people || mayDouble(match) || justTaken(match)) news = '';
        match.rolls.push(this.#rolls.at(turn));
        this.#save();
      }
      const side = sideAt(match, turn);
      let dice = match.rolls[turn]!;
      if (turn === 0) {
        // Red's die comes from the left, so it stays there. Dice that are turned around count from the right.
        if (!(this.#opposite && side === -1)) dice = [dice[1], dice[0]];
        await this.#rollOff(at, dice, side);
        if (gone()) return false;
      }
      const person = side === 1 || this.#people;
      if (turn === 0 && this.#people) news = `White rolled ${match.rolls[0]![0]} and Red ${match.rolls[0]![1]}, so ${named(side, PEOPLE)} starts. `;
      else if (turn === 0) news = `You rolled ${match.rolls[0]![0]} and the computer ${match.rolls[0]![1]}, so ${side === 1 ? 'you start' : 'it starts'}. `;
      const seen = side === 1 ? at : flip(at);
      const ways = new Turn(seen, dice).results();
      this.#tray ||= off(at, 1) + off(at, -1) > 0;
      if (this.#people) this.#hand(side);
      else this.#title.textContent = side === 1 ? 'Your turn' : 'Computer’s turn';
      this.#offer(person ? side : undefined);
      this.#panel.replaceChildren(...this.#mover.controls);
      let end: string;
      if (person) {
        end = await this.#yours(seen, dice, ways, news + (turn === 0 ? '' : `${this.#people ? named(side, PEOPLE) : 'You'} rolled ${said(dice)}`), side);
        if (gone()) return false;
        // The next person sees what was played until they roll. The computer needs no telling.
        if (this.#people) this.#mover.board.last(endpoints(ways.get(end)!).trails, side);
        if (side === -1) end = encode(flip(decode(end)));
      } else {
        const steps = await this.#theirs(at, dice, ways, news, turn);
        if (gone()) return false;
        if (steps.length) await this.#mover.board.play(steps, -1);
        if (gone()) return false;
        this.#mover.board.last(endpoints(steps).trails, -1);
        end = encode(steps.length ? flip(decode([...ways].find(([, way]) => way === steps)![0])) : at);
        news = steps.length ? `Computer played ${notation(steps)}. ` : `Computer rolled ${said(dice)} but couldn’t move. `;
      }
      match.ends.push(end);
      this.#save();
      if (person) news = '';
    }
  }

  /** Shows who starts, before anything says so. */
  async #rollOff(at: Position, dice: Dice, side: Side): Promise<void> {
    this.#title.textContent = 'Who starts?';
    this.#offer();
    this.#still(at, 1);
    this.#panel.replaceChildren(...this.#mover.controls);
    this.#mover.say.textContent = '';
    await this.#mover.board.rollOff(dice, side);
  }

  /** A person's turn. Positions are from their own side, the answer included. */
  #yours(at: Position, dice: Dice, ways: Map<string, Step[]>, opening: string, side: Side): Promise<string> {
    const { board, say } = this.#mover;
    const stuck = ways.size === 1 && [...ways.values()][0]!.length === 0;
    // Buttons that were just switched off leave the keyboard nowhere.
    if (document.activeElement === document.body) this.#title.focus({ preventScroll: true });
    return new Promise((answer) => {
      this.#answer = answer;
      if (!stuck) {
        this.#tray ||= [...ways.values()].some((steps) => steps.some((s) => s.to === OFF));
        const ask = (roll: boolean) => this.#mover.ask({ position: at, dice }, this.#tray, opening.trimEnd().replace(/[^.]$/, '$&.'), undefined, roll);
        if (this.#tutor) this.#answer = this.#tutor.watch({ position: at, dice, side, ways, again: () => ask(false) }, answer);
        // The opening dice have already been rolled.
        ask(this.#match.ends.length > 0);
        return;
      }
      board.set(side === 1 ? at : flip(at), this.#tray);
      board.choose({ actions: new Map() });
      this.#mover.stop(at);
      say.textContent = '';
      void board.roll(dice, side).then(() => {
        say.textContent = `${opening}, but can’t move.`;
        this.#panel.replaceChildren(this.#mover.controls[0]!, button('Carry on', () => answer(encode(at))));
      });
    });
  }

  async #theirs(at: Position, dice: Dice, ways: Map<string, Step[]>, news: string, turn: number): Promise<Step[]> {
    const { board, say } = this.#mover;
    board.set(at, this.#tray);
    board.choose({ actions: new Map() });
    this.#mover.stop(at);
    say.textContent = '';
    const seen = async () => {
      if (turn === 0) board.dice(dice, undefined, -1);
      else await board.roll(dice, -1);
      say.textContent = turn === 0 ? news : `Computer rolled ${said(dice)}.`;
      await wait(turn === 0 ? 2 * PAUSE : PAUSE);
    };
    const [end] = await Promise.all([
      this.#brain.choose(encode(flip(at)), dice, this.#match.level!, this.#rolls.chance(turn)),
      seen(),
    ]);
    const steps = ways.get(end);
    if (!steps) throw new Error('The computer tried an illegal move');
    if (!this.#tray && steps.some((s) => s.to === OFF)) {
      this.#tray = true;
      board.set(at, true);
    }
    return steps;
  }
}

/** The board and the dice of a finished game. */
export function finished(match: Match, names = YOU_AND_COMPUTER): { board: HTMLElement; dice: HTMLElement } {
  const board = new Board(() => undefined);
  const turn = match.ends.length - 1;
  const last = turnSteps(match, turn);
  const side = sideAt(match, turn);
  const person = side === 1 || match.level === undefined;
  if (person) board.face(side);
  board.set(position(match), true);
  board.dice(match.rolls[turn], undefined, side);
  if (match.cube && !crawford(match)) board.cube(cubeOf(match));
  board.last(endpoints(last).trails, side, true);

  const [you, them] = [countDice(match, 1), countDice(match, -1)];
  const row = (label: string, a: string | number, b: string | number) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, String(a)), h('td', {}, String(b)));
  /** What the cube went up to before a turn, if it did. */
  const doubled = (at: number): number | undefined => {
    const i = match.cube?.doubles.findIndex((d) => d.turn === at) ?? -1;
    return i < 0 ? undefined : 2 ** (i + 1);
  };
  const list = h('ol', { class: 'record' });
  const every = h('details', {}, h('summary', {}, 'Every roll and move'), list);
  every.addEventListener('toggle', () => {
    if (list.childElementCount) return;
    list.append(
      ...match.ends.map((_, i) => {
        const steps = turnSteps(match, i);
        const value = doubled(i);
        return h('li', {}, h('strong', {}, short(named(sideAt(match, i), names))), ` ${value ? `doubled to ${value}, taken. ` : ''}${said(match.rolls[i]!)}: ${steps.length ? notation(steps) : 'no move'}`);
      }),
      ...(result(match)?.dropped ? [h('li', {}, h('strong', {}, short(named(sideAt(match, turn + 1), names))), ` doubled to ${doubled(turn + 1)}, dropped.`)] : []),
    );
  });
  const dice = h('div', { class: 'dice' },
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Dice'), ...names.map((name) => h('th', { scope: 'col' }, short(name))))),
      h('tbody', {}, row('Rolls', you.rolls, them.rolls), row('Pips a roll', you.average.toFixed(1), them.average.toFixed(1)), row('Doubles', you.doubles, them.doubles))),
    every);
  return { board: board.el, dice };
}

function turnSteps(match: Match, turn: number): Step[] {
  const side: Side = sideAt(match, turn);
  const from = decode(match.ends[turn - 1] ?? START);
  const to = decode(match.ends[turn]!);
  return (side === 1 ? findPlay(from, match.rolls[turn]!, to) : findPlay(flip(from), match.rolls[turn]!, flip(to))) ?? [];
}

/** What White and Red are called, as they'd start a sentence. */
export type Names = readonly [white: string, red: string];
export const YOU_AND_COMPUTER: Names = ['You', 'The computer'];
export const PEOPLE: Names = ['White', 'Red'];

export function verdict({ winner, points }: Outcome, names = YOU_AND_COMPUTER, what: 'game' | 'match' = 'game'): string {
  const prize = what === 'match' ? ' the match' : points === 1 ? '' : points === 2 ? ' a gammon' : ' a backgammon';
  const name = names[winner === 1 ? 0 : 1];
  return `${name} won${prize}${name === YOU_AND_COMPUTER[1] ? '' : '!'}`;
}

/** What the margin means, in words. */
export function margin({ winner, points, pips, dropped }: Outcome, names = YOU_AND_COMPUTER): string {
  if (dropped) return `${names[winner === 1 ? 1 : 0]} dropped the double.`;
  const gap = `By ${pips} ${pips === 1 ? 'pip' : 'pips'}.`;
  if (points === 1) return gap;
  const loser = names[winner === 1 ? 1 : 0];
  return points === 2
    ? `${gap} ${loser} didn’t bear off a single checker, so it counts double.`
    : `${gap} ${loser} still had a checker in the winner’s home or on the bar, so it counts three times.`;
}
