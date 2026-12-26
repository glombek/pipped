import { LAUNCH } from '../challenges/games.ts';
import { linkedNumber } from '../challenges/share.ts';
import { Keep } from '../challenges/store.ts';
import { dayOf, formatDay, localDay, numberOn } from '../core/dates.ts';
import { DAILY, allDone, compare, dayResults, decodeDay, gameLink, keepRival, nextGame, rivalFor, shareDay } from '../game/today.ts';
import { h } from './dom.ts';
import { Shell, button, deviceStorage, header, sharing } from './shell.ts';

const games = (n: number) => (n === 1 ? 'one game' : `${['no', '', 'two', 'three', 'four'][n]} games`);

/** One day's games together: where a friend's challenge to all of them starts and ends. */
export class DayPage extends Shell {
  #keep = new Keep(deviceStorage());

  async start(): Promise<void> {
    this.#open();
    addEventListener('hashchange', () => this.#open());
    // Coming back from a game can show the page just as it was left.
    addEventListener('pageshow', (event) => event.persisted && this.#open());
  }

  #open(): void {
    const today = numberOn(localDay(), LAUNCH);
    const number = linkedNumber(location.search) ?? today;
    // Somewhere it's already tomorrow.
    if (number > today + 1) {
      this.show('message', header('Daily games', `#${number}`), h('h1', {}, 'Not open yet'),
        h('p', {}, `These games open on ${formatDay(dayOf(number, LAUNCH))}.`),
        button('Today’s games', () => location.assign('./')));
      return;
    }
    const sent = decodeDay(location.hash);
    if (sent) keepRival(this.#keep, number, sent);
    const rival = sent ?? rivalFor(this.#keep, number);
    const mine = dayResults(deviceStorage(), number);
    const next = nextGame(mine);
    const who = rival && (rival.name || 'Your friend');

    let title = number === today ? 'Today’s games' : `Games from ${formatDay(dayOf(number, LAUNCH))}`;
    let lead = 'Four games, new every day. Finish them all, then challenge a friend.';
    if (allDone(mine)) lead = 'All four finished. Challenge a friend to do better.';
    if (rival) {
      title = `${rival.name || 'A friend'} has challenged you!`;
      lead = 'Play the same four games, then see who did better. You see each of their results once you’ve played that game.';
    }
    if (rival && allDone(mine)) {
      const each = DAILY.map((game, i) => compare(game, mine[i]!, rival.results[i]!));
      const won = each.filter((c) => c > 0).length;
      const lost = each.filter((c) => c < 0).length;
      const level = won + lost < DAILY.length ? `, with ${games(DAILY.length - won - lost)} level` : '';
      title = won > lost ? 'You pipped them!' : won < lost ? 'You’ve been pipped!' : 'Neck and neck';
      lead = won > lost ? `You won ${games(won)} to ${rival.name || 'your friend'}’s ${lost}${level}.`
        : won < lost ? `${who} won ${games(lost)} to your ${won}${level}.`
        : won === 0 ? `You and ${rival.name || 'your friend'} finished level in every game.`
        : `You and ${rival.name || 'your friend'} won ${games(won)} each${level}.`;
    }

    const rows = DAILY.map((game, i) => {
      const own = mine[i];
      const theirs = rival?.results[i];
      const state = !own ? (game.begun(deviceStorage(), number) ? 'Carry on' : 'Play')
        : !theirs ? '' : ['Lost', 'Level', 'Won'][compare(game, own, theirs) + 1]!;
      return h('li', {}, h('a', { class: 'row', href: gameLink(i, number, today, rival) },
        h('span', { class: 'when' }, h('strong', {}, game.name),
          own && h('span', {}, `${rival ? 'You: ' : ''}${game.headline(own)}`),
          own && theirs && h('span', {}, `${who}: ${game.headline(theirs)}`)),
        h('strong', { class: own ? '' : 'go' }, state)));
    });
    this.show(
      'results',
      header('Daily games', `#${number}`),
      h('div', { class: 'ending' }, h('h1', {}, title)),
      h('p', { class: 'lead' }, lead),
      h('ul', { class: 'rows day' }, ...rows),
      next >= 0
        ? h('a', { class: 'main', href: gameLink(next, number, today, rival) }, `${mine.some((r) => r) ? 'Next' : 'Start with'}: ${DAILY[next]!.name}`)
        : allDone(mine) && sharing(this.#keep, rival ? 'Send yours back' : 'Share all 4 games', (name) => shareDay(number, { results: mine, name }, this.#page)),
    );
  }

  #page = new URL('./daily', location.href).href;
}

