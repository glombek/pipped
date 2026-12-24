import { Loader, Unavailable, type Index } from '../challenges/load.ts';
import { GAME, grade, type Challenge, type Decision, type Grade } from '../challenges/on-a-roll.ts';
import { MAX_NAME, cleanName, decodeResult, linkedNumber, shareText, type SharedResult } from '../challenges/share.ts';
import { Store, isFinished, type Saved } from '../challenges/store.ts';
import { dayOf, formatDay, localDay, numberOn } from '../core/dates.ts';
import { notation } from '../core/notation.ts';
import { OFF, WHITE_BAR, decode, encode, flip, off, pipCount, type Position } from '../core/position.ts';
import { Turn, type Step } from '../core/rules.ts';
import { SCORING, isPerfect, markFor, pointsFor, totalScore, type Mark } from '../core/scoring.ts';
import { Board, type Choices } from './board.ts';
import { h, wait } from './dom.ts';
import * as draw from './drawings.ts';

type Place = number | 'off';
const percent = (thousandths: number) => `${(thousandths / 10).toFixed(1)}%`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const ordinals = new Intl.PluralRules('en', { type: 'ordinal' });
const ENDINGS: Record<string, string> = { one: 'st', two: 'nd', few: 'rd' };
const ordinal = (n: number) => `${n}${ENDINGS[ordinals.select(n)] ?? 'th'}`;

export class App {
  #root: HTMLElement;
  #page: string;
  #store: Store;
  #loader: Loader;
  #index!: Index;
  /** Raised whenever a new screen replaces the old one, so late animations know to stop. */
  #screen = 0;
  #friend: { number: number; result: SharedResult } | undefined;
  /** True while leaving would interrupt a round. The update prompt waits for it. */
  busy = false;
  onScreen: () => void = () => undefined;

  constructor(root: HTMLElement, base: string) {
    this.#root = root;
    this.#page = new URL(`${base}${GAME.type}`, location.href).href;
    let storage: Storage | undefined;
    try {
      storage = localStorage;
    } catch {
      // Blocked by the browser. Results last until the app closes.
    }
    this.#store = new Store(storage);
    this.#loader = new Loader(base);
  }

  get #today(): number {
    return numberOn(localDay(), this.#index.launch);
  }

  async start(): Promise<void> {
    try {
      this.#index = await this.#loader.index();
    } catch (error) {
      return this.#problem(error, () => void this.start());
    }
    void this.#loader.keepAhead(this.#today, this.#index.last);
    this.#open();
    addEventListener('hashchange', () => this.#open());
    // Left open overnight, the start screen should offer the new day. A round in progress is left alone.
    let day = this.#today;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || this.#today === day || this.busy) return;
      day = this.#today;
      if (linkedNumber(location.search) === undefined) void this.#home(day);
      void this.#loader.keepAhead(day, this.#index.last);
    });
  }

  /** Follows the address: today's challenge, or the one in a shared link. */
  #open(): void {
    const linked = linkedNumber(location.search);
    const number = linked ?? this.#today;
    const result = linked === undefined ? undefined : decodeResult(location.hash);
    this.#friend = result && { number, result };
    const saved = this.#store.load(number);
    if (saved && isFinished(saved) && result) return this.#versus(saved, result);
    void this.#home(number);
  }

  #show(name: string, ...content: (Node | false | undefined)[]): number {
    this.#root.dataset.screen = name;
    this.#root.replaceChildren(...content.filter((c): c is Node => c instanceof Node));
    scrollTo(0, 0);
    const heading = this.#root.querySelector<HTMLElement>('h1');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
    this.busy = name === 'play';
    this.onScreen();
    return ++this.#screen;
  }

  #brand = () => h('p', { class: 'brand' }, h('strong', {}, 'Pipped'), ' daily backgammon');

  #header = (number: number) =>
    h('header', {}, this.#brand(), h('div', { class: 'title' }, h('span', { class: 'game' }, GAME.name), h('span', { class: 'number' }, `#${number}`)));

  #progress(losses: readonly number[], current: number): HTMLElement {
    const marks = Array.from({ length: GAME.decisions }, (_, i) =>
      i < losses.length ? draw.mark(markFor(losses[i]!)) : draw.pending(i === current),
    );
    return h('div', { class: 'progress' }, h('div', { class: 'marks' }, ...marks), h('span', {}, `Decision ${current + 1} of ${GAME.decisions}`));
  }

  #button = (text: string, onclick: () => void, kind = 'main') => h('button', { type: 'button', class: kind, onclick }, text);

  #problem(error: unknown, retry: () => void): void {
    const offline = error instanceof Unavailable;
    this.#show(
      'message',
      this.#brand(),
      h('h1', {}, offline ? 'You’re offline' : 'Something went wrong'),
      h('p', {}, offline
        ? 'This challenge isn’t saved on your device yet. Connect to the internet once and the next 30 days are saved for playing offline.'
        : error instanceof Error ? `${error.message}.` : 'Please try again.'),
      this.#button('Try again', retry),
      this.#button('All challenges', () => this.#index ? this.#history() : location.reload(), 'quiet'),
    );
  }

  // Start

  async #home(number: number): Promise<void> {
    const today = this.#today;
    if (number < 1 || number > today + 1 || number > this.#index.last) {
      const none = number > this.#index.last && number <= today + 1;
      this.#show(
        'message',
        this.#brand(),
        h('h1', {}, none ? 'No new challenge yet' : 'Not open yet'),
        h('p', {}, none
          ? 'We’ve run out of new challenges for now. If you’re offline, connect to the internet to check for more. Earlier ones are still here to play.'
          : number < 1 ? 'The first challenge hasn’t opened yet.' : `Challenge #${number} opens on ${formatDay(dayOf(number, this.#index.launch))}.`),
        this.#button('All challenges', () => this.#history()),
      );
      return;
    }
    const saved = this.#store.load(number);
    if (saved && isFinished(saved)) return this.#results(saved);
    const friend = this.#friend?.number === number ? this.#friend.result : undefined;
    const label = saved?.losses.length ? 'Carry on with' : 'Play';
    const dated = number === today ? 'Everyone gets the same positions today.' : `This one is from ${formatDay(dayOf(number, this.#index.launch))}.`;
    this.#show(
      'start',
      draw.startArt(),
      h('div', { class: 'panel' },
        h('div', {}, this.#brand(), h('h1', {}, GAME.name)),
        friend
          ? h('p', { class: 'lead' }, h('strong', {}, friend.name || 'A friend'), ' has challenged you. Play the same eight decisions, then see who did better.')
          : h('p', { class: 'lead' }, `Eight decisions, one best move each. ${dated}`),
        h('div', { class: 'actions' },
          this.#button(`${label} challenge #${number}`, () => void this.#load(number)),
          this.#button('How it works', () => this.#help(number), 'quiet'),
          this.#button('All challenges', () => this.#history(), 'quiet')),
      ),
    );
  }

  #help(number: number): void {
    const { bestUpTo, smallUpTo, blunderUpTo, marks } = SCORING;
    const row = (kind: Mark, detail: string) =>
      h('li', {}, draw.mark(kind), h('div', {}, h('strong', {}, marks[kind].label), h('span', {}, detail)));
    this.#show(
      'text',
      this.#brand(),
      h('h1', {}, 'How it works'),
      h('p', {}, 'You play White, moving from the 24 point down to 1 and then off the board. Tap a checker, then tap where it should go. Undo as often as you like before you confirm.'),
      h('p', {}, 'After each decision you see the best move, and the game carries on from there whatever you played. So everyone faces the same eight positions.'),
      h('ul', { class: 'key' },
        row('best', `Or as good as: within ${bestUpTo / 1000} points a game`),
        row('small', `Costs up to ${smallUpTo / 1000} points a game`),
        row('blunder', `Costs up to ${blunderUpTo / 1000} points a game`),
        row('big', 'Costs more than that')),
      h('p', { class: 'fine' }, 'Moves are judged by the wildbg engine, which plays each position out thousands of times. The rolls are picked so that every turn is a real decision, so they aren’t a fair sample of dice.'),
      h('p', { class: 'fine' }, 'Results stay on this device. Browsers can clear them, and adding Pipped to your home screen makes that less likely.'),
      this.#button('Back', () => void this.#home(number)),
      h('p', { class: 'fine' }, h('a', { href: 'licences.txt' }, 'Licences')),
    );
  }

  #history(): void {
    // The shared link has done its job. Reloading from here should give today's challenge.
    this.#friend = undefined;
    if (location.search || location.hash) history.replaceState(null, '', location.pathname);
    const today = this.#today;
    const rows = Array.from({ length: Math.max(0, Math.min(today, this.#index.last)) }, (_, i) => {
      const number = Math.min(today, this.#index.last) - i;
      const saved = this.#store.load(number);
      const done = saved && isFinished(saved);
      return h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => void this.#home(number) },
        h('span', { class: 'when' }, h('strong', {}, `#${number}`), ` ${number === today ? 'Today' : formatDay(dayOf(number, this.#index.launch))}`),
        h('strong', {}, done ? String(totalScore(saved.losses)) : saved?.losses.length ? 'Carry on' : 'Play')));
    });
    this.#show(
      'text',
      this.#brand(),
      h('h1', {}, 'All challenges'),
      rows.length > 0 ? h('ul', { class: 'rows' }, ...rows) : h('p', {}, 'The first challenge hasn’t opened yet.'),
      this.#button('Back to today', () => void this.#home(today)),
    );
  }

  // Playing

  async #load(number: number): Promise<void> {
    const screen = this.#screen;
    this.busy = true; // From the tap, so nothing takes over while the challenge loads.
    try {
      const challenge = await this.#loader.challenge(number);
      if (screen !== this.#screen) return;
      const saved = this.#store.load(number) ?? this.#store.start(number, localDay());
      // Safari and others are less likely to clear storage once asked.
      void navigator.storage?.persist?.().catch(() => undefined);
      this.#play(challenge, saved);
    } catch (error) {
      if (screen === this.#screen) this.#problem(error, () => void this.#load(number));
    }
  }

  #play(challenge: Challenge, saved: Saved): void {
    let turn: Turn;
    let selected: number | undefined;
    let tapped: (place: Place) => void = () => undefined;
    const board = new Board((place) => tapped(place));
    const top = h('div', { class: 'top' });
    const panel = h('div', { class: 'below' });
    const screen = this.#show('play', h('div', { class: 'head' }, this.#header(challenge.number), top), board.el, panel);
    const gone = () => screen !== this.#screen;

    const heading = (title: string) => h('h1', {}, title);
    const pips = (position: Position) => h('p', { class: 'pips' }, h('span', {}, `You, White: ${pipCount(position, 1)} pips`), h('span', {}, `Computer, Red: ${pipCount(position, -1)}`));

    const refresh = (decision: Decision, note?: string) => {
      const options = turn.options();
      const starts = [...new Set(options.map((o) => o.from))];
      if (selected !== undefined && !starts.includes(selected)) selected = undefined;
      // A checker on the bar has to come in first, so save the tap.
      if (selected === undefined && starts.length === 1 && (starts[0] === WHITE_BAR || turn.played.length > 0)) selected = starts[0];
      const destinations = selected === undefined ? new Map<number, Step[]>() : turn.destinations(selected);
      const actions: Choices['actions'] = new Map(starts.map((s) => [s, s === selected ? 'Selected' : 'Select']));
      const targets = [...destinations.keys()].map((to): Place => (to === OFF ? 'off' : to));
      for (const t of targets) actions.set(t, 'Move here');
      board.choose({ actions, selected, targets });
      board.dice(decision.dice, turn.remaining);

      const done = turn.complete;
      const played = turn.played.length > 0 ? `${notation(turn.played)} played. ` : note ? `${note} ` : '';
      const left = [...new Set(turn.remaining)].join(' and ');
      const roll = decision.dice.join('-');
      say.textContent = done
        ? `${notation(turn.played)}. Confirm when you’re happy.`
        : turn.played.length > 0
          ? `${played}Now use the ${left}.`
          : `${played}You rolled ${roll}.`;
      undo.disabled = turn.played.length === 0;
      confirm.disabled = !done;
      status.replaceChildren(pips(turn.position));

      tapped = (place) => {
        if (moving) return;
        const target = place === 'off' ? OFF : place;
        const path = destinations.get(target);
        if (path && targets.includes(place)) return void move(decision, path);
        if (typeof place === 'number' && starts.includes(place)) {
          selected = place === selected ? undefined : place;
          refresh(decision, note);
        }
      };
    };

    let moving = false;
    const move = async (decision: Decision, path: Step[]) => {
      moving = true;
      selected = undefined;
      board.choose({ actions: new Map() });
      for (const step of path) turn.play(step);
      board.dice(decision.dice, turn.remaining);
      await board.play(path);
      moving = false;
      if (!gone()) refresh(decision);
    };

    const say = h('p', { class: 'say', 'aria-live': 'polite' });
    const status = h('div');
    const undo = h('button', { type: 'button', class: 'second', onclick: () => void takeBack() }, draw.undoIcon(), 'Undo');
    const confirm = h('button', { type: 'button', class: 'main', onclick: () => finish() }, 'Confirm move');
    let decision!: Decision;
    let number = 0;

    const takeBack = async () => {
      if (moving || !turn.undo()) return;
      moving = true;
      selected = undefined;
      undo.disabled = confirm.disabled = true;
      board.choose({ actions: new Map() });
      await board.morph(turn.position);
      moving = false;
      if (!gone()) refresh(decision);
    };

    const ask = (note?: string) => {
      number = saved.losses.length;
      decision = challenge.decisions[number]!;
      turn = new Turn(decision.position, decision.dice);
      selected = undefined;
      top.replaceChildren(this.#progress(saved.losses, number), h('div', { class: 'prompt' }, heading('Find White’s best move'), say));
      panel.replaceChildren(status, h('div', { class: 'pair' }, undo, confirm));
      refresh(decision, note);
    };

    const finish = () => {
      if (moving || !turn.complete) return;
      const position = encode(turn.position);
      const graded = grade(decision, position);
      saved.choices.push(position);
      saved.losses.push(graded.loss);
      saved.rolls.push(decision.dice);
      this.#store.save(saved);
      void feedback(graded);
    };

    const feedback = async (graded: Grade) => {
      moving = true;
      const last = saved.losses.length === GAME.decisions;
      const same = graded.chosen === graded.best;
      const next = this.#button(last ? 'See your result' : same ? 'Carry on' : 'Continue from the best move', () => {
        if (last) this.#finish(saved);
        else void reply();
      });
      const title = h('h1', { tabindex: '-1' }, same ? 'Best move' : graded.mark === 'best' ? 'As good as the best' : SCORING.marks[graded.mark].label);
      top.replaceChildren(this.#progress(saved.losses, number));
      panel.replaceChildren(...this.#verdict(graded, decision.outcomes.length, title), next);
      title.focus({ preventScroll: true });
      board.choose({ actions: new Map() });
      board.dice(decision.dice);
      if (!same) {
        await wait(700);
        if (gone() || number !== saved.losses.length - 1) return;
        await board.morph(decision.position);
        if (gone() || number !== saved.losses.length - 1) return;
        await board.play(graded.bestSteps);
      }
      if (gone() || replying) return;
      board.choose({ actions: new Map(), ...endpoints(graded.bestSteps) });
      moving = false;
    };

    let replying = false;
    const reply = async () => {
      if (replying) return;
      replying = true;
      const { reply: answer, outcomes } = decision;
      const best = decode(outcomes[0]!.position);
      board.set(best, needsTray(decision));
      board.choose({ actions: new Map() });
      const { dice, steps, position } = answer!;
      say.textContent = '';
      top.replaceChildren(this.#progress(saved.losses, number + 1), h('div', { class: 'prompt' }, heading(`Computer rolls ${dice.join('-')}`), say));
      undo.disabled = confirm.disabled = true;
      panel.replaceChildren(status, h('div', { class: 'pair' }, undo, confirm));
      status.replaceChildren(pips(best));
      board.dice(dice, dice[0] === dice[1] ? Array<number>(4).fill(dice[0]) : dice, -1);
      await wait(700);
      if (gone()) return;
      await board.play(steps, -1);
      await wait(350);
      if (gone()) return;
      const following = challenge.decisions[number + 1]!;
      board.set(position, needsTray(following));
      replying = moving = false;
      ask(steps.length > 0 ? `Computer played ${notation(steps)}.` : 'Computer couldn’t move.');
    };

    const first = challenge.decisions[saved.losses.length]!;
    board.set(first.position, needsTray(first));
    ask();
  }

  #verdict(graded: Grade, moves: number, title: HTMLElement): HTMLElement[] {
    const { chosen, best, mark, rank } = graded;
    const drop = best.win - chosen.win;
    const detail =
      chosen === best
        ? `${percent(best.win)} chance of winning`
        : mark !== 'best' && drop < 5
          ? 'Wins about as often, but for fewer points'
          : drop > 0
            ? `Win chance drops ${(drop / 10).toFixed(1)} points`
            : 'Too close to call';
    const ranked = rank > 1 && `Ranked ${ordinal(rank)} of ${moves} moves`;
    const bar = (label: string, steps: Step[], win: number, kind: string) => {
      const fill = h('div', { class: `fill ${kind}` });
      fill.style.width = percent(win);
      return h('div', {}, h('p', { class: 'bar-label' }, h('span', {}, `${label} `, h('strong', {}, notation(steps))), h('strong', {}, percent(win))), h('div', { class: 'bar' }, fill));
    };
    return [
      h('div', { class: 'verdict' }, draw.mark(mark), h('div', {}, title, h('p', {}, detail), ranked && h('p', {}, ranked))),
      h('div', { class: 'bars' },
        chosen !== best && bar('You played', graded.chosenSteps, chosen.win, mark),
        bar(chosen === best ? 'You played' : 'Best was', graded.bestSteps, best.win, 'best')),
    ];
  }

  // Afterwards

  #finish(saved: Saved): void {
    const friend = this.#friend;
    if (friend?.number === saved.number) this.#versus(saved, friend.result);
    else this.#results(saved);
  }

  #results(saved: Saved, plain = false): void {
    const score = totalScore(saved.losses);
    const days = this.#store.streak(this.#today, this.#index.launch);
    const streak = days > 1 && h('p', { class: 'streak' }, `${days} days`, h('br'), 'in a row');
    if (isPerfect(saved.losses) && !plain) {
      this.#show(
        'perfect',
        draw.perfectArt(),
        h('div', { class: 'panel' },
          h('div', {}, this.#brand(), h('h1', {}, 'You’re on a roll!'), h('p', { class: 'lead' }, `Eight out of eight, no mistakes on #${saved.number}.`)),
          h('div', {},
            h('div', { class: 'total' }, h('p', { class: 'score' }, h('strong', {}, '100'), h('span', {}, '/100')), streak),
            h('div', { class: 'marks wide' }, ...saved.losses.map(() => draw.mark('best')))),
          this.#sharing(saved, 'Share result'),
          this.#button('Review your moves', () => this.#results(saved, true), 'quiet')),
      );
      return;
    }
    const rows = saved.losses.map((loss, i) =>
      h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => void this.#review(saved, i) },
        h('span', { class: 'n' }, String(i + 1)), draw.mark(markFor(loss)), h('span', { class: 'when' }, SCORING.marks[markFor(loss)].label), draw.smallDice(saved.rolls[i]!), h('strong', {}, String(pointsFor(loss))))));
    this.#show(
      'results',
      this.#header(saved.number),
      h('div', { class: 'total' }, h('h1', { class: 'score', 'aria-label': `${score} out of 100` }, h('strong', {}, String(score)), h('span', {}, '/100')), streak),
      h('ol', { class: 'rows' }, ...rows),
      h('p', { class: 'fine' }, 'Tap a decision to look at it again.'),
      this.#sharing(saved, 'Share result'),
      this.#button('What the marks mean', () => this.#help(saved.number), 'quiet'),
      this.#button('All challenges', () => this.#history(), 'quiet'),
    );
  }

  #sharing(saved: Saved, text: string): HTMLElement {
    const name = h('input', { id: 'name', type: 'text', maxlength: MAX_NAME, autocomplete: 'given-name', value: this.#store.name, placeholder: 'Optional' });
    name.addEventListener('change', () => (this.#store.name = cleanName(name.value)));
    const said = h('p', { class: 'fine', 'aria-live': 'polite' });
    const share = async () => {
      const message = shareText(saved.number, { losses: saved.losses, name: cleanName(name.value) }, this.#page);
      if (navigator.share) {
        try {
          return await navigator.share({ text: message });
        } catch (error) {
          if ((error as Error).name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(message);
        said.textContent = 'Copied. Paste it to a friend.';
      } catch {
        const box = h('textarea', { readonly: true, rows: 6, 'aria-label': 'Your result to copy' });
        box.value = message;
        said.replaceChildren('Copy this:', box);
        box.select();
      }
    };
    return h('div', { class: 'sharing' },
      h('label', { for: 'name' }, 'Your name, for friends'), name,
      h('button', { type: 'button', class: 'main', onclick: () => void share() }, draw.shareIcon(), text),
      said);
  }

  #versus(saved: Saved, friend: SharedResult): void {
    const mine = totalScore(saved.losses);
    const theirs = totalScore(friend.losses);
    const who = friend.name || 'Your friend';
    const gap = plural(Math.abs(mine - theirs), 'point');
    const at = `${GAME.name}\u00a0#${saved.number}`;
    const [title, detail] =
      theirs > mine
        ? ['You’ve been pipped!', `${who} beat you by ${gap} at ${at}.`]
        : theirs < mine
          ? ['You pipped them!', `You beat ${friend.name || 'your friend'} by ${gap} at ${at}.`]
          : ['Neck and neck', `You and ${friend.name || 'your friend'} both scored ${mine} at ${at}.`];
    const row = (name: string, losses: readonly number[]) =>
      h('div', { class: 'player' }, h('p', {}, h('span', {}, name), h('strong', {}, String(totalScore(losses)))),
        h('div', { class: 'marks wide' }, ...losses.map((l) => draw.mark(markFor(l)))));
    this.#show(
      'versus',
      draw.pippedArt(),
      h('div', { class: 'panel' },
        h('div', {}, this.#brand(), h('h1', {}, title!), h('p', { class: 'lead' }, detail!)),
        row(who, friend.losses),
        row('You', saved.losses),
        this.#sharing(saved, 'Send yours back'),
        this.#button('Your full result', () => this.#results(saved), 'quiet')),
    );
  }

  async #review(saved: Saved, i: number): Promise<void> {
    const screen = this.#screen;
    let challenge: Challenge;
    try {
      challenge = await this.#loader.challenge(saved.number);
    } catch (error) {
      if (screen === this.#screen) this.#problem(error, () => void this.#review(saved, i));
      return;
    }
    if (screen !== this.#screen) return;
    const decision = challenge.decisions[i]!;
    const graded = grade(decision, saved.choices[i]!);
    const board = new Board(() => undefined);
    const same = graded.chosen === graded.best;
    const views: [string, Position, Step[]][] = [
      ['Before', decision.position, []],
      ['Your move', decode(graded.chosen.position), graded.chosenSteps],
    ];
    if (!same) views.push(['Best move', decode(graded.best.position), graded.bestSteps]);
    const tabs = views.map(([label], v) => h('button', { type: 'button', onclick: () => look(v) }, label));
    const look = (v: number) => {
      const [, position, steps] = views[v]!;
      tabs.forEach((t, j) => t.setAttribute('aria-pressed', String(j === v)));
      board.choose({ actions: new Map() });
      void board.morph(position).then(() => {
        if (tabs[v]!.getAttribute('aria-pressed') === 'true') board.choose({ actions: new Map(), ...endpoints(steps) });
      });
    };
    const go = (to: number) => () => void this.#review(saved, to);
    const previous = this.#button('Previous', go(i - 1), 'second');
    const following = this.#button('Next', go(i + 1), 'second');
    previous.disabled = i === 0;
    following.disabled = i === GAME.decisions - 1;
    board.set(decision.position, needsTray(decision));
    board.dice(decision.dice);
    this.#show(
      'review',
      h('div', { class: 'head' }, this.#header(saved.number), h('div', { class: 'top' }, this.#progress(saved.losses, i))),
      board.el,
      h('div', { class: 'below' },
        h('div', { class: 'tabs', role: 'group', 'aria-label': 'Show on the board' }, ...tabs),
        ...this.#verdict(graded, decision.outcomes.length, h('h1', {}, SCORING.marks[graded.mark].label)),
        h('div', { class: 'pair' }, previous, following),
        this.#button('Back to your result', () => this.#results(saved, true), 'quiet')),
    );
    look(views.length - 1);
  }
}

/** Where the checkers left and landed, leaving out stops along the way. */
function endpoints(steps: readonly Step[]): { ghosts: Place[]; arrivals: Place[] } {
  const ghosts: Place[] = [];
  const arrivals: Place[] = [];
  for (const { from, to } of steps) {
    const passing = arrivals.indexOf(from);
    if (passing >= 0) arrivals.splice(passing, 1);
    else ghosts.push(from);
    arrivals.push(to === OFF ? 'off' : to);
  }
  return { ghosts, arrivals };
}

/** Room for borne-off checkers, only when someone has some or could during this turn. */
function needsTray(decision: Decision): boolean {
  const red = decision.reply && off(flip(decision.reply.position), 1) > 0;
  return red || off(decision.position, -1) > 0 || decision.outcomes.some((o) => off(decode(o.position), 1) > 0);
}
