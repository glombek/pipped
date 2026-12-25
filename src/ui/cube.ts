import { gain, type Advice, type Answering, type Doubling } from '../engine/cube.ts';
import type { Stake } from '../game/cube.ts';

export const points = (n: number): string => (n === 1 ? '1 point' : `${n} points`);
const share = (chance: number): string => `${Math.round(chance * 100)}%`;
const capital = (words: string): string => words[0]!.toUpperCase() + words.slice(1);

/** Worth mentioning, in points a game. */
const NOTABLE = 0.02;
/** Worth stopping someone for, as with their moves. */
const COSTLY = 0.08;

/** What the tutor has to say about the cube, and what it would do. */
export interface Tip<Choice> {
  title: string;
  why: string;
  best: Choice;
}

/** From the side of whoever might double. `them` is the other player, as in "the computer". */
export function doublingTip(advice: Advice, { value, needs }: Stake, them: string): Tip<Doubling> | undefined {
  const { win, gammons, take, drop, losers } = advice;
  const chances = `You win about ${share(win)} of the time from here`;
  if (gain(advice, 'double') > NOTABLE) {
    const tip = (why: string): Tip<Doubling> => ({ title: 'Time to double', why, best: 'double' });
    if (needs && needs[1] <= value) return tip(`Losing this game loses the match anyway, so doubling risks nothing, and winning would count for ${points(2 * value)}.`);
    if (take > drop) {
      return tip(`${chances}. That’s enough that ${them} should drop, so you’d ${needs && needs[0] <= value ? 'win the match' : `win ${points(value)}`} now instead of risking it.`);
    }
    if (losers >= 6) return tip(`${chances}. ${capital(them)} should still take, but about ${losers} of your 36 rolls would put you too far ahead for that next turn. Double while they’ll play on for more.`);
    if (needs && win < 0.65) return tip(`${chances}. At this score, the extra points help you more than they’d help ${them}.`);
    return tip(`${chances}. ${capital(them)} should still take, and you’re far enough ahead to play for more.`);
  }
  if (take > drop && gain(advice, 'roll') > NOTABLE) {
    return {
      title: 'Too good to double',
      why: `${chances}${gammons > 0.15 ? `, and get a gammon about ${share(gammons)} of the time` : ''}. If you double, ${them} should drop, and you’d only win ${points(value)}. Playing on is worth more.`,
      best: 'roll',
    };
  }
  return undefined;
}

/** Why not to double, if it would cost much. */
export function objection(advice: Advice, stake: Stake, them: string): Tip<Doubling> | undefined {
  if (gain(advice, 'roll') <= COSTLY) return undefined;
  const { win, roll, take, drop, gammoned } = advice;
  if (take > drop) return doublingTip(advice, stake, them);
  const cost = stake.needs
    ? `Your chance of winning the match would drop ${(100 * (roll - take)).toFixed(1)} points.`
    : `It would cost about ${((roll - take) / stake.value).toFixed(2)} points a game${stake.value > 1 ? ', times the cube' : ''}.`;
  const danger = gammoned > 0.25 ? `, and lose a gammon about ${share(gammoned)} of the time` : '';
  return {
    title: 'Too early to double',
    why: `You win about ${share(win)} of the time from here${danger}. That’s not enough of a lead to play for more, and only ${them} could double next. ${cost}`,
    best: 'roll',
  };
}

/** For whoever has been offered a double. The advice and the stake are still from the doubler's side. */
export function answeringTip(advice: Advice, { value, needs }: Stake): Tip<Answering> {
  const { win, gammons, needed } = advice;
  const best = gain(advice, 'take') >= 0 ? 'take' : 'drop';
  const close = Math.abs(gain(advice, 'take')) < NOTABLE;
  const title = `${best === 'take' ? 'Take it' : 'Drop it'}${close ? ', but it’s close' : ''}`;
  if (needs && needs[0] <= value) return { title, why: 'Dropping would lose the match, so there’s nothing to lose by playing on.', best };
  const [mine, enough] = [share(1 - win), share(needed)];
  const chances = `You win about ${mine} of the time from here`;
  const compared = mine === enough ? `which is ${best === 'take' ? 'only just' : 'not quite'} enough` : best === 'take' ? `and only need about ${enough}` : `and would need about ${enough}`;
  return best === 'take'
    ? { title, best, why: `${chances}, ${compared}. On average, playing on for ${points(2 * value)} loses less than giving up ${points(value)} now.` }
    : { title, best, why: `${chances}, ${compared}${gammons > 0.25 ? `, as you’d lose a gammon about ${share(gammons)} of the time` : ''}. Better to lose ${points(value)} than play on for ${points(2 * value)}.` };
}
