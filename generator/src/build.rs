//! Builds one challenge: eight connected decisions that follow the best move.
use crate::analysis::{Analyst, Move, mix};
use crate::format::*;
use engine::dice::Dice;
use engine::position::{GamePhase, GameState, OngoingPhase, Position, STARTING};
use std::time::{Duration, Instant};

/// Same threshold as the app's "best, or as good as".
const FREE: f64 = 0.02;
/// A clear gap to the second-best move makes a decision easy.
const EASY_GAP: f64 = 0.10;
const MAX_EASY: usize = 3;
const MAX_RACE: usize = 2;
/// How far rollouts may put the shallow favourite behind before the decision is dropped.
const MAX_DISAGREEMENT: f64 = 0.05;
const ROLL_TRIES: usize = 14;
const TIME_LIMIT: Duration = Duration::from_secs(15 * 60);

type Roll = [u8; 2];

fn roll(rng: &mut fastrand::Rng) -> Roll {
    [rng.u8(1..=6), rng.u8(1..=6)]
}

pub fn dice([a, b]: Roll) -> Dice {
    Dice::new(a.into(), b.into())
}

pub fn build(analyst: &Analyst, number: u32) -> Result<Challenge, String> {
    let kind = TYPE.bytes().fold(0u64, |h, b| mix(h, b.into()));
    let seed = mix(mix(kind, number.into()), GENERATOR.into());
    let started = Instant::now();
    for attempt in 0.. {
        if started.elapsed() > TIME_LIMIT {
            break;
        }
        let mut rng = fastrand::Rng::with_seed(mix(seed, attempt));
        let Some(start) = sample_start(analyst, &mut rng) else {
            continue;
        };
        if let Some(decisions) = sequence(analyst, start, &mut rng) {
            return Ok(Challenge {
                schema: SCHEMA,
                kind: TYPE.into(),
                number,
                date: date_of(number),
                engine: ENGINE.into(),
                generator: GENERATOR,
                decisions,
            });
        }
    }
    Err(format!("challenge {number} hit its time limit"))
}

/// Plays a slightly varied engine game to a balanced middle-game position.
fn sample_start(analyst: &Analyst, rng: &mut fastrand::Rng) -> Option<Position> {
    let mut position = STARTING;
    let turns = 2 * rng.usize(2..=9);
    for _ in 0..turns {
        let moves = analyst.quick(&position, &dice(roll(rng)));
        let best = moves[0].score.equity;
        let good = moves
            .iter()
            .take_while(|m| best - m.score.equity < 0.04)
            .count();
        position = moves[rng.usize(0..good)].position.sides_switched();
        if position.game_state() != GameState::Ongoing {
            return None;
        }
    }
    let win = f64::from(analyst.win(&position));
    ((0.35..=0.7).contains(&win) && !is_race(&position)).then_some(position)
}

fn is_race(position: &Position) -> bool {
    position.game_phase() == GamePhase::Ongoing(OngoingPhase::Race)
}

/// Rolls are drawn again when they would give a forced or trivial turn, so the dice
/// in a challenge are chosen to be interesting. They are not a fair sample.
fn sequence(
    analyst: &Analyst,
    mut position: Position,
    rng: &mut fastrand::Rng,
) -> Option<Vec<Decision>> {
    let mut decisions: Vec<Decision> = Vec::with_capacity(DECISIONS);
    let (mut easy, mut race) = (0, 0);
    while decisions.len() < DECISIONS {
        let last = decisions.len() == DECISIONS - 1;
        let racing = is_race(&position);
        if racing && race == MAX_RACE {
            return None;
        }
        let mut found = None;
        for _ in 0..ROLL_TRIES {
            let rolled = roll(rng);
            let seed = rng.u64(..);
            let reply = roll(rng);
            let shallow = analyst.shallow(&position, &dice(rolled));
            if !worthwhile(&shallow) {
                continue;
            }
            let moves = analyst.deepen(&shallow, seed);
            let favourite = moves.iter().find(|m| m.position == shallow[0].position)?;
            if loss(&moves, favourite) > MAX_DISAGREEMENT || !worthwhile(&moves) {
                continue;
            }
            let is_easy = moves[1].score.equity < moves[0].score.equity - EASY_GAP;
            if is_easy && easy == MAX_EASY {
                continue;
            }
            let mut decision = Decision {
                position: encode(&position),
                dice: rolled,
                results: moves
                    .iter()
                    .map(|m| {
                        let milli = |x: f64| (x * 1000.0).round() as i32;
                        (
                            encode(&m.position),
                            milli(m.score.equity),
                            milli(m.score.win),
                        )
                    })
                    .collect(),
                reply: None,
            };
            if last {
                found = Some((decision, is_easy, position));
                break;
            }
            let theirs = moves[0].position.sides_switched();
            if theirs.game_state() != GameState::Ongoing {
                continue;
            }
            let next = analyst.shallow(&theirs, &dice(reply))[0]
                .position
                .sides_switched();
            if next.game_state() != GameState::Ongoing
                || !(0.08..=0.92).contains(&analyst.win(&next))
            {
                continue;
            }
            decision.reply = Some(reply);
            found = Some((decision, is_easy, next));
            break;
        }
        let (decision, is_easy, next) = found?;
        decisions.push(decision);
        easy += usize::from(is_easy);
        race += usize::from(racing);
        position = next;
    }
    Some(decisions)
}

fn loss(moves: &[Move], m: &Move) -> f64 {
    moves[0].score.equity - m.score.equity
}

/// Enough choices, and enough of them wrong, for the turn to be a real decision.
fn worthwhile(moves: &[Move]) -> bool {
    let wrong = moves.iter().filter(|m| loss(moves, m) > FREE).count();
    moves.len() >= 5 && wrong * 2 >= moves.len() && moves.iter().any(|m| loss(moves, m) > 0.08)
}

impl Analyst {
    /// Win chance for the player on turn, before rolling.
    pub fn win(&self, position: &Position) -> f32 {
        use engine::evaluator::Evaluator;
        self.net().eval(position).win()
    }
}
