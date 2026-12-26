//! Bear off: taking checkers off while the opponent still has a chance to hit.
use crate::analysis::{Analyst, Depth, Move, mix};
use crate::build::{Roll, decision, dice, loss, roll};
use crate::format::*;
use engine::dice::ALL_21;
use engine::position::{GameState, O_BAR, Position, STARTING, X_BAR};
use rayon::prelude::*;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Bump whenever the same number would produce a different challenge.
pub const PICKER: u32 = 2;
/// What a simple habit must cost for a decision to count as a question.
const TRAP: f64 = 0.06;
const GLANCE_TRAP: f64 = 0.03;
const GLANCE_FREE: f64 = 0.05;
/// As good as best.
const FREE: f64 = 0.02;
/// How far the best move must lead, at a quick look and when played out.
const QUICK_GAP: f64 = 0.04;
const GAP: f64 = 0.02;
/// Of a round's decisions, at least this many are trade-offs.
const TRADE_OFFS: usize = 2;
/// At least this many beat even a sensible rule, and at most this many are about hitting.
const HARD: usize = 1;
/// This many rounds at the start have no more hard ones than that, as everyone is new to the game.
const GENTLE: usize = 3;
const MOST_HITS: usize = 2;
/// With fewer checkers than this, the last decisions run out of choices.
const FEWEST_TO_START: u8 = 9;
/// The player's winning chance at the start of a round.
const IN_DOUBT: std::ops::RangeInclusive<f64> = 0.2..=0.85;
/// Of a round's stored replies, at most this many leave the opponent unable to move.
const MOST_STUCK: usize = 1;
/// Decisions with the same roll in one round.
const MOST_SAME_ROLL: usize = 2;
/// The same checkers and roll never come up twice. For this many rounds, nor does anything much like them.
const REMEMBERED: usize = 30;
const REMEMBERED_AT_LEAST: usize = 7;
/// Rounds to wait before teaching "a shot is coming anyway, so take a checker off" again.
const NUDGE_REST: usize = 2;
/// Rounds to wait before opening with the same roll again.
const OPENING_REST: usize = 3;
/// Fewer awkward rolls than this isn't much of a reason. The app gives it as one from here too.
const CLEARLY_FEWER: u8 = 4;
const FEWEST_MOVES: usize = 3;
const MOST_MOVES: usize = 30;
/// Opponent's rolls to try after each move, and positions to look at in all, before moving on to another game.
const REPLIES: usize = 3;
const BUDGET: u32 = 100;
/// More of them for a round that got as far as being played out.
const EXTRA: u32 = 15;
const TIME_LIMIT: Duration = Duration::from_secs(30 * 60);

/// Played until nobody can be hit. 1,296 games for each round.
const DEPTH: Depth = Depth {
    rounds: 2,
    plies: 1000,
    stop_at_race: true,
};

/// How many of the opponent's 36 rolls can hit something. Tries them all with the rules.
pub fn shots(after_move: &Position) -> u8 {
    let theirs = after_move.sides_switched();
    ALL_21
        .iter()
        .filter(|(dice, _)| {
            theirs
                .all_positions_after_moving(dice)
                .iter()
                .any(|p| p.pip(X_BAR) > after_move.pip(X_BAR))
        })
        .map(|(_, ways)| *ways as u8)
        .sum()
}

pub fn left(position: &Position) -> u8 {
    (1..=X_BAR).map(|i| position.pip(i).max(0) as u8).sum()
}

/// The player is bearing off, and one or two of the opponent's checkers are behind some of theirs.
pub fn suitable(p: &Position, checkers: std::ops::RangeInclusive<u8>) -> bool {
    let home = (7..=X_BAR).all(|i| p.pip(i) <= 0);
    let waiting: i8 = (O_BAR..=6).map(|i| (-p.pip(i)).max(0)).sum();
    home && checkers.contains(&left(p)) && (1..=2).contains(&waiting) && contact(p)
}

/// Once both sides have taken a checker off there are no gammons, so points and winning chances
/// always agree. It also means there's a race to win, which is what makes a risk worth taking.
fn theirs_off(p: &Position) -> i8 {
    15 - (0..=24).map(|i| (-p.pip(i)).max(0)).sum::<i8>()
}

fn contact(p: &Position) -> bool {
    let rear = (O_BAR..=24).find(|&i| p.pip(i) < 0);
    let front = (1..=X_BAR).rev().find(|&i| p.pip(i) > 0);
    matches!((rear, front), (Some(rear), Some(front)) if rear < front)
}

/// One slightly varied engine game. Calls `seen` with every position that suits.
fn play(analyst: &Analyst, rng: &mut fastrand::Rng, mut seen: impl FnMut(&Position)) {
    let mut position = STARTING;
    while position.game_state() == GameState::Ongoing {
        if suitable(&position, 7..=12) {
            seen(&position);
        }
        let moves = analyst.quick(&position, &dice(roll(rng)));
        let best = moves[0].score.equity;
        let good = moves
            .iter()
            .take_while(|m| best - m.score.equity < 0.04)
            .count();
        position = moves[rng.usize(0..good)].position.sides_switched();
    }
}

/// What a decision asks of the player.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Kind {
    /// Taking the most off is a mistake, because it leaves too many shots.
    Safe,
    /// The safest move is a mistake: the extra shots are worth it.
    Bold,
    /// The safest move that takes the most off is a mistake for a reason that comes later.
    Ahead,
}
use Kind::*;

struct Facts {
    off: i16,
    shots: i16,
    hits: bool,
    loss: f64,
    fewer_wins: f64,
}

/// What a decision asks, once it's known to be a good question.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Question {
    kind: Kind,
    /// Taking the most off means leaving more shots than the safest move does.
    trade_off: bool,
    /// The best move hits.
    hit: bool,
    /// Even a sensible rule gets it wrong: hit if you can, otherwise take the most off that leaves
    /// no more than two shots over the fewest.
    hard: bool,
    /// The best move leaves only a shot or two more than the least that can be managed.
    nudge: bool,
}

const TOO_EASY: &str = "2 too easy";

/// What a decision asks, or why it isn't a good question.
fn question(before: &Position, moves: &[Move], trap: f64) -> Result<Question, &'static str> {
    let facts: Vec<Facts> = moves
        .iter()
        .map(|m| Facts {
            off: (left(before) - left(&m.position)).into(),
            shots: shots(&m.position).into(),
            hits: m.position.pip(O_BAR) < before.pip(O_BAR),
            loss: loss(moves, m),
            fewer_wins: moves[0].score.win - m.score.win,
        })
        .collect();
    let best = &facts[0];
    let fewest = facts.iter().map(|f| f.shots).min().unwrap();
    // Each habit prefers the lowest key.
    let greedy = |f: &Facts| (-f.off, f.shots, 0, 0);
    let timid = |f: &Facts| (f.shots, -f.off, 0, 0);
    let sensible = |f: &Facts| (-i16::from(f.hits), f.shots.max(fewest + 2), -f.off, f.shots);
    let (greedy_cost, timid_cost) = (cost(&facts, greedy), cost(&facts, timid));
    let trade_off = facts.iter().min_by_key(|f| greedy(f)).unwrap().shots > fewest;
    let (kind, mistake) = if timid_cost.0 >= trap {
        let bold = best.shots > fewest;
        (if bold { Bold } else { Ahead }, timid_cost)
    } else if trade_off && greedy_cost.0 >= trap && timid_cost.0 <= FREE {
        (Safe, greedy_cost)
    } else {
        return Err(TOO_EASY);
    };
    if mostly_gammons(mistake.0, mistake.1) || mostly_gammons(facts[1].loss, facts[1].fewer_wins) {
        return Err("2 mostly about gammons");
    }
    Ok(Question {
        kind,
        trade_off,
        hit: best.hits,
        hard: cost(&facts, sensible).0 >= trap,
        nudge: is_nudge(best.shots, fewest),
    })
}

fn is_nudge(best: i16, fewest: i16) -> bool {
    fewest > 0 && (1..=2).contains(&(best - fewest))
}

/// What following a habit costs, in points and in wins. Moves it can't tell apart are averaged.
fn cost(facts: &[Facts], key: impl Fn(&Facts) -> (i16, i16, i16, i16)) -> (f64, f64) {
    let least = facts.iter().map(&key).min().unwrap();
    let (loss, wins, n) = facts
        .iter()
        .filter(|f| key(f) == least)
        .fold((0.0, 0.0, 0.0), |(l, w, n), f| {
            (l + f.loss, w + f.fewer_wins, n + 1.0)
        });
    (loss / n, wins / n)
}

/// How many of the player's next 36 rolls leave something to hit whatever they do, if the opponent
/// stays put.
fn awkward_rolls(after_move: &Position) -> u8 {
    ALL_21
        .iter()
        .filter(|(dice, _)| {
            after_move
                .all_positions_after_moving(dice)
                .iter()
                .all(|p| shots(&p.sides_switched()) > 0)
        })
        .map(|(_, ways)| *ways as u8)
        .sum()
}

/// Each extra win is worth two points, one won and one not lost. The rest of a loss is gammons.
/// The player sees winning chances, so a mistake that costs only gammons would look like no mistake.
fn mostly_gammons(loss: f64, fewer_wins: f64) -> bool {
    2.0 * fewer_wins < loss / 2.0
}

/// Counts what was thrown away, and why.
#[derive(Default)]
pub struct Tally(BTreeMap<&'static str, u64>);

impl Tally {
    fn add(&mut self, what: &'static str) {
        self.count(what, 1);
    }

    fn count(&mut self, what: &'static str, n: u64) {
        *self.0.entry(what).or_default() += n;
    }

    fn merge(&mut self, other: Tally) {
        for (what, n) in other.0 {
            self.count(what, n);
        }
    }
}

impl std::fmt::Display for Tally {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        let list: Vec<String> = self.0.iter().map(|(k, n)| format!("{k}: {n}")).collect();
        write!(f, "{}", list.join(", "))
    }
}

struct Candidate {
    dice: Roll,
    moves: Vec<Move>,
    question: Question,
}

/// The better moves must be told apart, and winning chances must tell the same story as points.
fn clear(moves: &[Move], gap: f64) -> Result<(), &'static str> {
    if loss(moves, &moves[1]) < gap {
        return Err("2 too close");
    }
    if moves[1..]
        .iter()
        .any(|m| m.score.win > moves[0].score.win + 0.005)
    {
        return Err("2 win chance disagrees");
    }
    Ok(())
}

/// What can be ruled out from the legal moves alone.
fn playable(legal: &[Position]) -> Result<(), &'static str> {
    if legal.len() < 2 {
        return Err("2 forced");
    }
    if legal.len() < FEWEST_MOVES {
        return Err("2 too few moves");
    }
    if legal.iter().all(|p| shots(p) == 0) {
        return Err("2 nothing can be hit");
    }
    if legal.len() > MOST_MOVES {
        return Err("2 too many moves");
    }
    Ok(())
}

fn judge(position: &Position, moves: &[Move], gap: f64) -> Result<Question, &'static str> {
    let asked = question(position, moves, TRAP)?;
    clear(moves, gap)?;
    if !explained(position, moves, FREE) {
        return Err("2 no reason to give");
    }
    Ok(asked)
}

/// Whether the page can say what's wrong with every mistake. Fewer off or more shots speaks for
/// itself. Otherwise the best move has to hit more, or leave clearly fewer awkward rolls next turn.
fn explained(before: &Position, moves: &[Move], free: f64) -> bool {
    let facts = |m: &Move| {
        (
            left(before) - left(&m.position),
            shots(&m.position),
            before.pip(O_BAR) - m.position.pip(O_BAR),
        )
    };
    let (off, shot, hits) = facts(&moves[0]);
    let mut least = None;
    moves.iter().all(|m| {
        let (its_off, its_shots, its_hits) = facts(m);
        let puzzling = loss(moves, m) > free && its_off >= off && its_shots <= shot;
        if !puzzling || hits > its_hits {
            return true;
        }
        let least = *least.get_or_insert_with(|| awkward_rolls(&moves[0].position));
        awkward_rolls(&m.position) >= least + CLEARLY_FEWER
    })
}

const LOOKED_AT: [&str; BEAR_OFF.decisions] = [
    "0 positions looked at for decision 1",
    "0 positions looked at for decision 2",
    "0 positions looked at for decision 3",
    "0 positions looked at for decision 4",
    "0 positions looked at for decision 5",
];

/// What the player sees of a question: where their own checkers are, and the roll. The opponent's
/// side matters to the answer, but a player who met the rest before would feel they'd met it all.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct Asked {
    home: [i8; 6],
    dice: Roll,
}

impl Asked {
    fn new(position: &Position, [a, b]: Roll) -> Self {
        Self {
            home: std::array::from_fn(|i| position.pip(i + 1).max(0)),
            dice: [a.max(b), a.min(b)],
        }
    }

    /// The same roll, with at most one checker moved, or two added or taken away.
    fn is_like(&self, other: &Self) -> bool {
        self.dice == other.dice && apart(&self.home, &other.home) <= 2
    }
}

fn apart(a: &[i8; 6], b: &[i8; 6]) -> i8 {
    a.iter().zip(b).map(|(a, b)| (a - b).abs()).sum()
}

/// The ten rounds the game was tried out with, which people have played. They count as the rounds
/// before the first.
const TRIAL: [[(&str, Roll); 5]; 10] = [
    [
        ("223032", [6, 1]),
        ("223040", [2, 1]),
        ("233030", [2, 1]),
        ("232030", [3, 2]),
        ("232020", [4, 1]),
    ],
    [
        ("232230", [4, 2]),
        ("322220", [3, 1]),
        ("330220", [4, 1]),
        ("430300", [3, 1]),
        ("430200", [3, 1]),
    ],
    [
        ("323202", [2, 1]),
        ("322202", [6, 3]),
        ("323200", [2, 1]),
        ("322200", [2, 1]),
        ("402200", [3, 1]),
    ],
    [
        ("222230", [4, 1]),
        ("222220", [5, 2]),
        ("223200", [2, 1]),
        ("222200", [3, 1]),
        ("230200", [3, 1]),
    ],
    [
        ("232220", [5, 1]),
        ("232300", [3, 1]),
        ("232200", [3, 2]),
        ("330200", [4, 1]),
        ("230100", [2, 1]),
    ],
    [
        ("323022", [3, 2]),
        ("312022", [3, 1]),
        ("320022", [4, 1]),
        ("330030", [4, 1]),
        ("330020", [5, 1]),
    ],
    [
        ("332022", [5, 1]),
        ("232012", [6, 1]),
        ("232020", [2, 1]),
        ("122020", [4, 2]),
        ("223000", [2, 1]),
    ],
    [
        ("122222", [6, 1]),
        ("022221", [5, 4]),
        ("222210", [2, 1]),
        ("232200", [2, 1]),
        ("122200", [2, 1]),
    ],
    [
        ("203232", [6, 1]),
        ("212231", [4, 2]),
        ("223220", [4, 3]),
        ("323020", [2, 1]),
        ("322020", [4, 1]),
    ],
    [
        ("231221", [2, 1]),
        ("232220", [6, 1]),
        ("232300", [2, 2]),
        ("212200", [2, 2]),
        ("212000", [4, 1]),
    ],
];

/// The most of these that a round may ask.
struct Limits {
    nudges: usize,
    hard: usize,
}

/// The rounds before this one, oldest first.
pub struct History {
    rounds: Vec<Past>,
    /// Rounds in which nothing much like a new question may appear.
    remembered: usize,
}

struct Past {
    asked: Vec<Asked>,
    nudge: bool,
}

impl History {
    pub fn new(earlier: &[Challenge]) -> Result<Self, String> {
        let mut rounds: Vec<Past> = TRIAL
            .iter()
            .map(|round| Past {
                asked: round
                    .iter()
                    .map(|(home, dice)| Asked {
                        home: std::array::from_fn(|i| (home.as_bytes()[i] - b'0') as i8),
                        dice: *dice,
                    })
                    .collect(),
                nudge: false,
            })
            .collect();
        for c in earlier {
            rounds.push(Past {
                asked: asked(c)?,
                nudge: c.decisions.iter().any(|d| {
                    let shots = |o: &Outcome| o.bear.map_or(0, |b| i16::from(b.shots));
                    let fewest = d.results.iter().map(shots).min().unwrap_or(0);
                    is_nudge(shots(&d.results[0]), fewest)
                }),
            });
        }
        Ok(Self {
            rounds,
            remembered: REMEMBERED,
        })
    }

    fn last(&self, n: usize) -> &[Past] {
        &self.rounds[self.rounds.len().saturating_sub(n)..]
    }

    /// Whether this question would feel new, `first` in a round or later.
    fn is_new(&self, question: &Asked, first: bool) -> Result<(), &'static str> {
        if self.rounds.iter().any(|r| r.asked.contains(question)) {
            return Err("3 asked before");
        }
        let recent = self.last(self.remembered);
        if recent
            .iter()
            .any(|r| r.asked.iter().any(|a| a.is_like(question)))
        {
            return Err("3 much like one asked lately");
        }
        if first {
            let same_roll = |r: &Past| r.asked[0].dice == question.dice;
            let same_start = |r: &Past| r.asked[0].home == question.home;
            if self.last(OPENING_REST).iter().any(same_roll) || recent.iter().any(same_start) {
                return Err("3 opening too much like a recent one");
            }
        }
        Ok(())
    }

    fn limits(&self) -> Limits {
        let first_rounds = self.rounds.len() < TRIAL.len() + GENTLE;
        Limits {
            nudges: usize::from(!self.last(NUDGE_REST).iter().any(|r| r.nudge)),
            hard: if first_rounds { 1 } else { BEAR_OFF.decisions },
        }
    }
}

fn asked(c: &Challenge) -> Result<Vec<Asked>, String> {
    c.decisions
        .iter()
        .map(|d| Ok(Asked::new(&decode(&d.position)?, d.dice)))
        .collect()
}

/// Checks that no round asks what an earlier one did.
pub fn check_repeats(rounds: &[Challenge]) -> Result<(), String> {
    let mut seen = HashMap::new();
    for c in rounds {
        for question in asked(c)? {
            if let Some(before) = seen.insert(question, c.number) {
                return Err(format!("{} repeats a question from {before}", c.number));
            }
        }
    }
    Ok(())
}

/// A decision on the way to a round.
struct Step {
    position: Position,
    choice: Candidate,
    reply: Option<Reply>,
}

#[derive(Clone, Copy)]
struct Reply {
    dice: Roll,
    /// The opponent can't move.
    stuck: bool,
}

struct Search<'a> {
    analyst: &'a Analyst,
    history: &'a History,
    tally: Tally,
    /// Decisions that deeper analysis threw out.
    dropped: HashSet<(String, Roll)>,
    /// Decisions it agreed with.
    confirmed: HashMap<(String, Roll), (Decision, Question)>,
    /// Positions still to look at before giving up on this game.
    budget: u32,
}

impl Search<'_> {
    /// Every roll at `position` that makes a good question, by a quick look.
    fn candidates(&mut self, position: &Position, so_far: &[Step]) -> Vec<Candidate> {
        let mut found = vec![];
        for a in 1..=6u8 {
            for b in 1..=a {
                self.tally.add("1 rolls looked at");
                let legal: Vec<Position> = position
                    .all_positions_after_moving(&dice([a, b]))
                    .iter()
                    .map(Position::sides_switched)
                    .collect();
                if let Err(why) = playable(&legal) {
                    self.tally.add(why);
                    continue;
                }
                if let Err(why) = self.is_new(position, [a, b], so_far) {
                    self.tally.add(why);
                    continue;
                }
                if let Err(why) = self.glance(position, [a, b], so_far) {
                    self.tally.add(why);
                    continue;
                }
                let moves = self.analyst.shallow(position, &dice([a, b]));
                match judge(position, &moves, QUICK_GAP) {
                    Ok(question) => found.push(Candidate {
                        dice: [a, b],
                        moves,
                        question,
                    }),
                    Err(why) => self.tally.add(why),
                }
            }
        }
        found
    }

    /// Extends `so_far` to a whole round, or gives up. Follows the best move throughout.
    fn extend(
        &mut self,
        position: Position,
        so_far: &mut Vec<Step>,
        rng: &mut fastrand::Rng,
    ) -> Option<Vec<Decision>> {
        if self.budget == 0 {
            return None;
        }
        self.budget -= 1;
        self.tally.add(LOOKED_AT[so_far.len()]);
        let mut options = self.candidates(&position, so_far);
        rng.shuffle(&mut options);
        for option in options {
            if self.dropped.contains(&(encode(&position), option.dice)) {
                continue;
            }
            if !self.can_add(so_far, option.question) {
                self.tally.add("3 would make the round one-sided");
                continue;
            }
            let after = option.moves[0].position;
            let depth = so_far.len();
            let key = (encode(&position), option.dice);
            so_far.push(Step {
                position,
                choice: option,
                reply: None,
            });
            if depth + 1 == BEAR_OFF.decisions {
                if let Some(round) = self.confirm(so_far, rng) {
                    return Some(round);
                }
            } else {
                let stuck = so_far.iter().filter(|s| s.reply.is_some_and(|r| r.stuck));
                let may_be_stuck = stuck.count() < MOST_STUCK;
                for (reply, next) in self.replies(&after, may_be_stuck, rng) {
                    so_far[depth].reply = Some(reply);
                    if let Some(round) = self.extend(next, so_far, rng) {
                        return Some(round);
                    }
                    if self.dropped.contains(&key) || self.budget == 0 {
                        break;
                    }
                }
            }
            so_far.truncate(depth);
            // An earlier decision may have been dropped, which makes everything after it pointless.
            if so_far
                .iter()
                .any(|s| self.dropped.contains(&(encode(&s.position), s.choice.dice)))
            {
                return None;
            }
        }
        None
    }

    /// The network at a glance is much faster than looking a roll ahead, and good enough to skip
    /// most rolls that won't do.
    fn glance(
        &self,
        position: &Position,
        rolled: Roll,
        so_far: &[Step],
    ) -> Result<(), &'static str> {
        let moves = self.analyst.quick(position, &dice(rolled));
        match question(position, &moves, GLANCE_TRAP) {
            Err(why) if why == TOO_EASY => return Err("2 too easy at a glance"),
            Err(_) => return Ok(()),
            Ok(question) => {
                if !self.can_add(so_far, question) {
                    return Err("3 one-sided at a glance");
                }
            }
        }
        if !explained(position, &moves, GLANCE_FREE) {
            return Err("2 no reason to give at a glance");
        }
        Ok(())
    }

    fn can_add(&self, so_far: &[Step], question: Question) -> bool {
        let mut asked: Vec<Question> = so_far.iter().map(|s| s.choice.question).collect();
        asked.push(question);
        can_still_vary(&asked, &self.history.limits())
    }

    fn is_new(&self, position: &Position, dice: Roll, so_far: &[Step]) -> Result<(), &'static str> {
        let question = Asked::new(position, dice);
        self.history.is_new(&question, so_far.is_empty())?;
        let round = so_far
            .iter()
            .map(|s| Asked::new(&s.position, s.choice.dice));
        if round.clone().any(|a| a.is_like(&question)) {
            return Err("3 much like another in the round");
        }
        if round.filter(|a| a.dice == question.dice).count() == MOST_SAME_ROLL {
            return Err("3 same roll too often in the round");
        }
        Ok(())
    }

    /// A few of the opponent's rolls that can't hit and leave the player with something to worry about.
    fn replies(
        &mut self,
        after: &Position,
        may_be_stuck: bool,
        rng: &mut fastrand::Rng,
    ) -> Vec<(Reply, Position)> {
        let theirs = after.sides_switched();
        let mut rolls: Vec<Roll> = (1..=6).flat_map(|a| (1..=a).map(move |b| [a, b])).collect();
        rng.shuffle(&mut rolls);
        let mut found = vec![];
        for rolled in rolls {
            let legal = theirs.all_positions_after_moving(&dice(rolled));
            let stuck = legal[0].sides_switched() == theirs;
            if legal.iter().any(|p| p.pip(X_BAR) > 0) || (stuck && !may_be_stuck) {
                continue;
            }
            let next = self.analyst.shallow(&theirs, &dice(rolled))[0]
                .position
                .sides_switched();
            if suitable(&next, 2..=12) {
                let dice = rolled;
                found.push((Reply { dice, stuck }, next));
            }
            if found.len() == REPLIES {
                break;
            }
        }
        if found.is_empty() {
            self.tally.add("3 no reply keeps the danger");
        }
        found
    }

    /// Plays every move of every decision out, and keeps the round only if all of them hold up.
    fn confirm(&mut self, round: &[Step], rng: &mut fastrand::Rng) -> Option<Vec<Decision>> {
        let mut decisions = vec![];
        let mut asked = vec![];
        for step in round {
            let (position, quick) = (&step.position, &step.choice);
            let key = (encode(position), quick.dice);
            if !self.confirmed.contains_key(&key) {
                match self.play_out(position, quick, rng.u64(..)) {
                    Ok(found) => {
                        self.confirmed.insert(key.clone(), found);
                    }
                    Err(why) => {
                        self.tally.add(why);
                        self.dropped.insert(key);
                        self.budget += EXTRA;
                        return None;
                    }
                }
            }
            let (mut decision, question) = self.confirmed[&key].clone();
            decision.reply = step.reply.map(|r| r.dice);
            decisions.push(decision);
            asked.push(question);
        }
        if !can_still_vary(&asked, &self.history.limits()) {
            self.tally.add("5 round one-sided when played out");
            return None;
        }
        Some(decisions)
    }

    fn play_out(
        &mut self,
        position: &Position,
        quick: &Candidate,
        seed: u64,
    ) -> Result<(Decision, Question), &'static str> {
        self.tally.add("4 decisions played out");
        let moves = analyse(self.analyst, &quick.moves, seed, &DEPTH);
        if moves[0].position != quick.moves[0].position {
            return Err("5 playing it out prefers another move");
        }
        let question = judge(position, &moves, GAP)
            .map_err(|_| "5 no longer a good question when played out")?;
        let mut stored = decision(position, quick.dice, &moves);
        for (outcome, m) in stored.results.iter_mut().zip(&moves) {
            outcome.bear = Some(Bear {
                off: left(position) - left(&m.position),
                shots: shots(&m.position),
            });
        }
        Ok((stored, question))
    }
}

/// A round needs some of each, so that no simple rule gets through it.
fn can_still_vary(asked: &[Question], most: &Limits) -> bool {
    let count = |test: fn(&Question) -> bool| asked.iter().filter(|q| test(q)).count();
    let left = BEAR_OFF.decisions - asked.len();
    let (safe, bold, ahead) = (
        count(|q| q.kind == Safe),
        count(|q| q.kind == Bold),
        count(|q| q.kind == Ahead),
    );
    let short = [safe, bold, ahead].iter().filter(|&&n| n == 0).count();
    safe <= 2
        && ahead <= 3
        && short <= left
        && count(|q| q.nudge) <= most.nudges
        && count(|q| q.hit) <= MOST_HITS
        && count(|q| q.trade_off) + left >= TRADE_OFFS
        && count(|q| q.hard) <= most.hard
        && count(|q| q.hard) + left >= HARD
}

/// Games are played in batches, and the suitable positions they give are searched side by side. The
/// round always comes from the earliest game that has one, so the number of threads changes nothing.
const GAMES_AT_ONCE: u64 = 512;
/// Batches to try before settling for a round a little more like the ones before it.
const PATIENCE: u64 = 120;

pub fn build(
    analyst: &Analyst,
    number: u32,
    earlier: &[Challenge],
    tally: &mut Tally,
) -> Result<Challenge, String> {
    let mut history = History::new(earlier)?;
    let kind = BEAR_OFF.kind.bytes().fold(0u64, |h, b| mix(h, b.into()));
    let seed = mix(mix(kind, number.into()), PICKER.into());
    let started = Instant::now();
    let shared = Mutex::new(tally);
    for batch in 0.. {
        if started.elapsed() > TIME_LIMIT {
            break;
        }
        if batch == PATIENCE {
            history.remembered = REMEMBERED_AT_LEAST;
        }
        let history = &history;
        let games = batch * GAMES_AT_ONCE..(batch + 1) * GAMES_AT_ONCE;
        let starts: Vec<(Position, fastrand::Rng)> = games
            .into_par_iter()
            .filter_map(|game| {
                let mut rng = fastrand::Rng::with_seed(mix(seed, game));
                start(analyst, &mut rng).map(|position| (position, rng))
            })
            .collect();
        shared
            .lock()
            .unwrap()
            .count("0 games played", GAMES_AT_ONCE);
        let round = starts
            .into_par_iter()
            .with_max_len(1)
            .find_map_first(|(position, mut rng)| {
                let mut search = Search {
                    analyst,
                    history,
                    tally: Tally::default(),
                    dropped: HashSet::new(),
                    confirmed: HashMap::new(),
                    budget: BUDGET,
                };
                let round = search.extend(position, &mut vec![], &mut rng);
                if round.is_none() {
                    search.tally.add("6 games given up on");
                }
                shared.lock().unwrap().merge(search.tally);
                round
            });
        if let Some(decisions) = round {
            return Ok(Challenge {
                schema: SCHEMA,
                kind: BEAR_OFF.kind.into(),
                number,
                date: date_of(number),
                engine: ENGINE.into(),
                generator: PICKER,
                decisions,
            });
        }
    }
    Err(format!("bear off {number} hit its time limit"))
}

/// Plays a game, and picks one position from it to start a round from.
fn start(analyst: &Analyst, rng: &mut fastrand::Rng) -> Option<Position> {
    let mut found = vec![];
    play(analyst, rng, |p| {
        let win = f64::from(analyst.win(p));
        if theirs_off(p) > 0 && left(p) >= FEWEST_TO_START && IN_DOUBT.contains(&win) {
            found.push(*p);
        }
    });
    (!found.is_empty()).then(|| found[rng.usize(0..found.len())])
}

/// The parts of a file that only Bear off has. The rest is checked like any other challenge.
pub fn check(d: &Decision, first: bool) -> Result<(), String> {
    let before = decode(&d.position)?;
    if !suitable(&before, if first { 7..=12 } else { 2..=12 }) {
        return Err("not a contested bear-off".into());
    }
    for r in &d.results {
        let after = decode(&r.position)?;
        let expected = Bear {
            off: left(&before) - left(&after),
            shots: shots(&after),
        };
        if r.bear != Some(expected) {
            return Err(format!("{}: expected {expected:?}", r.position));
        }
    }
    if d.results.iter().all(|r| r.bear.unwrap().shots == 0) {
        return Err("nothing can be hit".into());
    }
    if let Some(reply) = d.reply {
        let theirs = decode(&d.results[0].position)?.sides_switched();
        let legal = theirs.all_positions_after_moving(&dice(reply));
        if legal.iter().any(|p| p.pip(X_BAR) > 0) {
            return Err("the opponent's stored roll could hit".into());
        }
    }
    Ok(())
}

pub fn study(
    analyst: &Analyst,
    games: u64,
    seed: u64,
    wanted: usize,
    deep: bool,
) -> Result<(), String> {
    let started = Instant::now();
    let mut found: Vec<Position> = vec![];
    let mut with_any = 0;
    let mut rng = fastrand::Rng::with_seed(mix(seed, 0));
    for _ in 0..games {
        let before = found.len();
        play(analyst, &mut rng, |p| found.push(*p));
        with_any += usize::from(found.len() > before);
    }
    eprintln!(
        "{games} games, {:.1}s, {with_any} with a suitable position, {} positions",
        started.elapsed().as_secs_f32(),
        found.len()
    );
    rng.shuffle(&mut found);
    let started = Instant::now();
    let (mut forced, mut safe) = (0, 0);
    let mut done = 0;
    for position in found {
        if done == wanted {
            break;
        }
        let rolled = roll(&mut rng);
        let shallow = analyst.shallow(&position, &dice(rolled));
        if shallow.len() < 2 {
            forced += 1;
            continue;
        }
        if shallow.iter().all(|m| shots(&m.position) == 0) {
            safe += 1;
            continue;
        }
        let moves = if deep {
            analyse(analyst, &shallow, mix(seed, done as u64 + 1), &DEPTH)
        } else {
            shallow.clone()
        };
        done += 1;
        let rows: Vec<_> = moves
            .iter()
            .map(|m| {
                let s = shallow.iter().find(|s| s.position == m.position).unwrap();
                (
                    encode(&m.position),
                    m.score.equity,
                    m.score.win,
                    left(&position) - left(&m.position),
                    shots(&m.position),
                    s.score.equity,
                )
            })
            .collect();
        println!(
            "{}",
            serde_json::json!({"position": encode(&position), "dice": rolled, "rows": rows})
        );
    }
    eprintln!(
        "{done} decisions in {:.1}s, skipped: {forced} forced, {safe} nothing can be hit",
        started.elapsed().as_secs_f32()
    );
    Ok(())
}

/// Every move played to the end of the game, so nothing rests on how the network scores a rare position.
fn analyse(analyst: &Analyst, shallow: &[Move], seed: u64, depth: &Depth) -> Vec<Move> {
    let mut moves: Vec<Move> = shallow
        .iter()
        .map(|m| Move {
            position: m.position,
            score: analyst.rollout_for(&m.position, seed, depth),
        })
        .collect();
    moves.sort_by(|a, b| b.score.equity.total_cmp(&a.score.equity));
    moves
}

#[cfg(test)]
mod tests {
    use super::*;

    fn board(white: &[(usize, i8)], red: &[(usize, i8)]) -> Position {
        let mut pips = [0i8; 26];
        for &(at, n) in white {
            pips[at] = n;
        }
        for &(at, n) in red {
            pips[at] = -n;
        }
        Position::try_from(pips).unwrap()
    }
    #[test]
    fn notices_questions_that_feel_the_same() {
        let ask = |home, dice| Asked { home, dice };
        let start = ask([0, 2, 0, 2, 2, 3], [4, 1]);
        for (home, dice, alike) in [
            ([0, 2, 0, 2, 2, 3], [4, 1], true),
            ([0, 2, 0, 2, 3, 2], [4, 1], true),
            ([0, 2, 0, 2, 2, 1], [4, 1], true),
            ([0, 3, 0, 2, 1, 2], [4, 1], false),
            ([0, 2, 0, 2, 2, 3], [4, 2], false),
        ] {
            assert_eq!(start.is_like(&ask(home, dice)), alike, "{home:?} {dice:?}");
        }
        let position = board(&[(6, 3), (5, 2), (4, 2), (2, 2)], &BAR);
        assert_eq!(Asked::new(&position, [1, 4]), start);
    }

    #[test]
    fn no_question_comes_up_twice() {
        let round = |number| -> Challenge {
            let path = format!("../public/challenges/bear-off/{number}.json");
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
        };
        let mut rounds = vec![round(1), round(2)];
        assert_eq!(check_repeats(&rounds), Ok(()));
        let history = History::new(&rounds).unwrap();
        let old = asked(&rounds[1]).unwrap()[3];
        assert_eq!(history.is_new(&old, false), Err("3 asked before"));
        rounds[0].decisions[2] = round(2).decisions[3].clone();
        assert_eq!(
            check_repeats(&rounds),
            Err("2 repeats a question from 1".into())
        );
    }

    const BAR: [(usize, i8); 4] = [(0, 1), (19, 5), (20, 5), (21, 4)];

    /// Rolls every way round and plays single checkers, without the engine's own list of turns.
    fn shots_by_hand(after: &Position) -> u8 {
        fn walk(p: Position, dice: &[usize], bar: i8, best: &mut (usize, bool), used: usize) {
            // `p` is seen by the side trying to hit. Its opponent's bar is at 0.
            let hit = -p.pip(O_BAR) > bar;
            if used > best.0 {
                *best = (used, hit);
            } else if used == best.0 {
                best.1 |= hit;
            }
            for i in 0..dice.len() {
                let mut rest = dice.to_vec();
                let die = rest.remove(i);
                let on_bar = p.pip(X_BAR) > 0;
                for from in (1..=X_BAR).filter(|&f| !on_bar || f == X_BAR) {
                    if p.pip(from) > 0
                        && let Some(next) = p.try_move_single_checker(from, die)
                    {
                        walk(next, &rest, bar, best, used + 1);
                    }
                }
            }
        }
        let theirs = after.sides_switched();
        let bar = -theirs.pip(O_BAR);
        let mut count = 0;
        for a in 1..=6 {
            for b in 1..=6 {
                let mut best = (0, false);
                if a == b {
                    walk(theirs, &[a; 4], bar, &mut best, 0);
                } else {
                    walk(theirs, &[a, b], bar, &mut best, 0);
                    if best.0 == 1 {
                        // Only one die fits, so it must be the higher one if possible.
                        best = (0, false);
                        walk(theirs, &[a.max(b)], bar, &mut best, 0);
                        if best.0 == 0 {
                            walk(theirs, &[a.min(b)], bar, &mut best, 0);
                        }
                    }
                }
                count += u8::from(best.1);
            }
        }
        count
    }

    #[test]
    fn counts_the_shots_in_the_spec() {
        let b = [(6, 2), (5, 2), (4, 2)];
        let table: [(&[(usize, i8)], [u8; 2], &[(usize, i8)], u8, u8); 8] = [
            (
                &[(6, 3), (5, 3), (4, 2)],
                [6, 1],
                &[(6, 2), (5, 2), (4, 3)],
                1,
                0,
            ),
            (
                &[(6, 3), (5, 3), (4, 2)],
                [6, 1],
                &[(6, 1), (5, 4), (4, 2)],
                1,
                16,
            ),
            (
                &[(6, 3), (5, 3), (4, 2)],
                [6, 1],
                &[(6, 2), (5, 3), (4, 1), (3, 1)],
                1,
                24,
            ),
            (&b, [5, 4], &[(6, 2), (5, 1), (4, 1)], 2, 26),
            (&b, [5, 4], &[(6, 2), (4, 2), (1, 1)], 1, 11),
            (&b, [6, 5], &[(6, 1), (5, 1), (4, 2)], 2, 27),
            (&b, [6, 5], &[(5, 2), (4, 2), (1, 1)], 1, 11),
            (&[(6, 2), (4, 2), (3, 2)], [6, 2], &[(4, 3), (3, 2)], 1, 0),
        ];
        for (start, rolled, end, off, hit) in table {
            let (start, end) = (board(start, &BAR), board(end, &BAR));
            let legal = start.all_positions_after_moving(&dice(rolled));
            assert!(legal.iter().any(|p| p.sides_switched() == end), "{end:?}");
            assert_eq!(
                (left(&start) - left(&end), shots(&end)),
                (off, hit),
                "{end:?}"
            );
            assert_eq!(shots_by_hand(&end), hit);
        }
    }

    #[test]
    fn counts_harder_shots() {
        let two = [(0, 2), (19, 5), (20, 5), (21, 3)];
        let both = [(0, 1), (2, 1), (19, 5), (20, 5), (21, 3)];
        let cases: [(Position, u8); 6] = [
            (board(&[(4, 1)], &BAR), 15),
            (board(&[(4, 1)], &two), 12),
            (board(&[(4, 1)], &both), 23),
            (board(&[(4, 1)], &[(2, 1), (19, 5), (20, 5), (21, 4)]), 12),
            (board(&[(4, 1), (3, 2), (1, 2)], &BAR), 12),
            // The last checker can use only one die, so it must use the higher.
            (board(&[(6, 2), (4, 2), (1, 1)], &[(0, 1)]), 7),
        ];
        for (position, expected) in cases {
            assert_eq!(shots(&position), expected, "{position:?}");
            assert_eq!(shots_by_hand(&position), expected, "{position:?}");
        }
    }

    /// Run with `cargo test --release -- --ignored --nocapture bear_noise`
    #[test]
    #[ignore = "a measurement, not a check"]
    fn bear_noise() {
        let analyst = Analyst::load("../engine/neural-nets").unwrap();
        for (position, rolled) in [
            (".bBec.b...............C.J.", [6, 1]),
            ("Acbbcb....A........BBBBBC.", [2, 1]),
            (".cB.cb...........AA.ABBEA.", [4, 4]),
            ("Abcd..b.................C.", [4, 2]),
        ] {
            let position = decode(position).unwrap();
            let moves = analyst.shallow(&position, &dice(rolled));
            let play =
                |i: usize, seed| analyst.rollout_for(&moves[i].position, seed, &DEPTH).equity;
            let gaps: Vec<f64> = (0..10).map(|s| play(0, s) - play(1, s)).collect();
            let mean = gaps.iter().sum::<f64>() / 10.0;
            let var = gaps.iter().map(|g| (g - mean).powi(2)).sum::<f64>() / 9.0;
            println!(
                "gap {mean:.4}, noise {:.4}, quick look {:.4}",
                var.sqrt(),
                loss(&moves, &moves[1])
            );
        }
    }

    #[test]
    fn counts_agree_on_random_positions() {
        let mut rng = fastrand::Rng::with_seed(7);
        for _ in 0..400 {
            let mut pips = [0i8; 26];
            for _ in 0..rng.usize(2..=9) {
                pips[rng.usize(1..=6)] += 1;
            }
            for _ in 0..rng.usize(1..=2) {
                let at = rng.usize(0..=5);
                if pips[at] <= 0 {
                    pips[at] -= 1;
                }
            }
            for _ in 0..rng.usize(0..=5) {
                pips[rng.usize(14..=24)] -= 1;
            }
            let position = Position::try_from(pips).unwrap();
            if position.game_state() == GameState::Ongoing {
                assert_eq!(shots(&position), shots_by_hand(&position), "{position:?}");
            }
        }
    }
}
