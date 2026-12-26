//! Shallow (two-ply) scores for every legal move, then rollouts for the ones that could matter.
use engine::composite::CompositeEvaluator;
use engine::dice::{ALL_441, Dice};
use engine::evaluator::Evaluator;
use engine::multiply::MultiPlyEvaluator;
use engine::position::{GamePhase, GameResult, GameState, OngoingPhase, Position};
use engine::probabilities::Probabilities;
use rayon::prelude::*;

/// Moves this close to the best are always rolled out; further ones only to make up MIN_ROLLED.
const ROLL_MARGIN: f64 = 0.08;
const FAR_MARGIN: f64 = 0.25;
const MIN_ROLLED: usize = 6;
const MAX_ROLLED: usize = 16;
/// Games per first two rolls. 441 weighted pairs make 1,296 games for each unit.
/// Four rounds put the noise in the gap between two moves near 0.008, against a 0.02 threshold.
const ROUNDS: usize = 4;
/// Random half moves after the two enumerated ones, before the network scores what is left.
const PLIES: usize = 8;

/// How a rollout plays on after its first two rolls. Games that end sooner are scored exactly.
pub struct Depth {
    /// Games per first two rolls, for each of the 1,296 ways to roll them.
    pub rounds: usize,
    /// Even, so the network always scores the same side.
    pub plies: usize,
    /// Once nobody can be hit, let the network's race score decide.
    pub stop_at_race: bool,
}

impl Depth {
    const STANDARD: Depth = Depth {
        rounds: ROUNDS,
        plies: PLIES,
        stop_at_race: false,
    };
}

#[derive(Clone, Copy, Debug)]
pub struct Score {
    pub equity: f64,
    pub win: f64,
}

#[derive(Clone, Debug)]
pub struct Move {
    /// From the point of view of the player who moved.
    pub position: Position,
    pub score: Score,
}

pub struct Analyst {
    net: MultiPlyEvaluator<CompositeEvaluator>,
}

impl Analyst {
    pub fn load(nets: &str) -> Result<Self, String> {
        let evaluator = CompositeEvaluator::from_file_paths_optimized(
            &format!("{nets}/contact.onnx"),
            &format!("{nets}/race.onnx"),
        )?;
        Ok(Self {
            net: MultiPlyEvaluator { evaluator },
        })
    }

    pub fn net(&self) -> &CompositeEvaluator {
        &self.net.evaluator
    }

    /// Points a game for the player on turn: from the network alone, and looking one roll ahead.
    pub fn worth(&self, position: &Position) -> (f64, f64) {
        let equity = |p: Probabilities| score(&p).equity;
        (
            equity(self.net().eval(position)),
            equity(self.net.eval(position)),
        )
    }

    /// Quick best move, for playing up to a starting position.
    pub fn quick(&self, position: &Position, dice: &Dice) -> Vec<Move> {
        self.net
            .evaluator
            .positions_and_probabilities_by_equity(position, dice)
            .into_iter()
            .map(|(position, p)| Move {
                position,
                score: score(&p),
            })
            .collect()
    }

    /// Every legal move, best first, each looking one roll ahead.
    pub fn shallow(&self, position: &Position, dice: &Dice) -> Vec<Move> {
        let mut moves: Vec<Move> = position
            .all_positions_after_moving(dice)
            .into_par_iter()
            .map(|theirs| Move {
                position: theirs.sides_switched(),
                score: flip(score(&self.net.eval(&theirs))),
            })
            .collect();
        sort(&mut moves);
        moves
    }

    /// Replaces the shallow scores. Moves too weak to be worth a rollout keep their
    /// shallow distance from the best move, so all scores share one scale.
    pub fn deepen(&self, shallow: &[Move], seed: u64) -> Vec<Move> {
        let best = shallow[0].score;
        let loss = |m: &Move| best.equity - m.score.equity;
        let close = shallow
            .iter()
            .take_while(|m| loss(m) <= ROLL_MARGIN)
            .count();
        let far = shallow.iter().take_while(|m| loss(m) <= FAR_MARGIN).count();
        let rolled = close.max(far.min(MIN_ROLLED)).min(MAX_ROLLED);
        let mut moves: Vec<Move> = shallow[..rolled]
            .iter()
            .map(|m| Move {
                position: m.position,
                score: self.rollout(&m.position, seed),
            })
            .collect();
        let shift = Score {
            equity: moves[0].score.equity - best.equity,
            win: moves[0].score.win - best.win,
        };
        moves.extend(shallow[rolled..].iter().map(|m| Move {
            position: m.position,
            score: Score {
                equity: m.score.equity + shift.equity,
                win: (m.score.win + shift.win).clamp(0.0, 1.0),
            },
        }));
        sort(&mut moves);
        moves
    }

    /// Every move of a decision uses the same seed, so they face the same dice.
    pub fn rollout(&self, after_move: &Position, seed: u64) -> Score {
        self.rollout_for(after_move, seed, &Depth::STANDARD)
    }

    pub fn rollout_for(&self, after_move: &Position, seed: u64, depth: &Depth) -> Score {
        debug_assert!(depth.plies.is_multiple_of(2));
        let theirs = after_move.sides_switched();
        if let GameState::GameOver(result) = theirs.game_state() {
            return flip(score(&Probabilities::from(result)));
        }
        let net = &self.net.evaluator;
        let sums: Vec<(f64, f64)> = ALL_441
            .par_iter()
            .enumerate()
            .map(|(i, (first, weight))| {
                let games = weight * depth.rounds;
                let mut rng = fastrand::Rng::with_seed(mix(seed, i as u64));
                let mut position = theirs;
                for (ply, dice) in first.iter().enumerate() {
                    position = net.best_position_by_equity(&position, dice);
                    if let GameState::GameOver(result) = position.game_state() {
                        let s = finish(&result, ply + 1);
                        return (s.equity * games as f64, s.win * games as f64);
                    }
                }
                let mut sum = (0.0, 0.0);
                for _ in 0..games {
                    let s = self.play_on(position, &mut rng, depth);
                    sum.0 += s.equity;
                    sum.1 += s.win;
                }
                sum
            })
            .collect();
        // Summed in order, so threads finishing differently can't change the answer.
        let total = (1296 * depth.rounds) as f64;
        let (equity, win) = sums.iter().fold((0.0, 0.0), |a, b| (a.0 + b.0, a.1 + b.1));
        flip(Score {
            equity: equity / total,
            win: win / total,
        })
    }

    /// Score for the side on turn at `position`, which is an even number of half moves from the root.
    fn play_on(&self, mut position: Position, rng: &mut fastrand::Rng, depth: &Depth) -> Score {
        for ply in 0..depth.plies {
            let dice = Dice::new(rng.usize(1..=6), rng.usize(1..=6));
            position = self.net.evaluator.best_position_by_equity(&position, &dice);
            if let GameState::GameOver(result) = position.game_state() {
                return finish(&result, ply + 1);
            }
            if depth.stop_at_race && is_race(&position) {
                let s = score(&self.net.evaluator.eval(&position));
                return if ply % 2 == 0 { flip(s) } else { s };
            }
        }
        score(&self.net.evaluator.eval(&position))
    }
}

const _: () = assert!(PLIES.is_multiple_of(2));

pub fn is_race(position: &Position) -> bool {
    position.game_phase() == GamePhase::Ongoing(OngoingPhase::Race)
}

/// `result` is seen by the side on turn after `plies` half moves; turn it to the side on turn at the start.
fn finish(result: &GameResult, plies: usize) -> Score {
    let s = score(&Probabilities::from(result.clone()));
    if plies % 2 == 1 { flip(s) } else { s }
}

fn score(p: &Probabilities) -> Score {
    Score {
        equity: f64::from(p.equity()),
        win: f64::from(p.win()),
    }
}

fn flip(s: Score) -> Score {
    Score {
        equity: -s.equity,
        win: 1.0 - s.win,
    }
}

fn sort(moves: &mut [Move]) {
    moves.sort_by(|a, b| b.score.equity.total_cmp(&a.score.equity));
}

/// SplitMix64, to derive independent seeds.
pub fn mix(seed: u64, n: u64) -> u64 {
    let mut z = seed.wrapping_add(n.wrapping_add(1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

#[cfg(test)]
mod tests {
    use super::*;
    use engine::position::STARTING;

    /// Run with `cargo test --release -- --ignored --nocapture noise`
    #[test]
    #[ignore = "a measurement, not a check"]
    fn noise() {
        let analyst = Analyst::load("../engine/neural-nets").unwrap();
        for dice in [Dice::new(3, 1), Dice::new(6, 4), Dice::new(5, 2)] {
            let moves = analyst.shallow(&STARTING, &dice);
            let mut gaps = vec![];
            let mut raw = vec![];
            for seed in 0..12 {
                let a = analyst.rollout(&moves[0].position, seed).equity;
                let b = analyst.rollout(&moves[1].position, seed).equity;
                gaps.push(a - b);
                raw.push(a);
            }
            let sd = |v: &[f64]| {
                let mean = v.iter().sum::<f64>() / v.len() as f64;
                (
                    mean,
                    (v.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / (v.len() - 1) as f64)
                        .sqrt(),
                )
            };
            println!(
                "{dice:?} equity {:?} gap {:?} shallow gap {:.4}",
                sd(&raw),
                sd(&gaps),
                moves[0].score.equity - moves[1].score.equity
            );
        }
    }
}
