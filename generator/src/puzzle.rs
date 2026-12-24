//! Builds one Blot puzzle: a single decision about a blot, where the natural-looking move is a blunder.
use crate::analysis::{Analyst, Move, mix};
use crate::build::{decision, dice, loss, roll, sample_start};
use crate::format::*;
use engine::position::{O_BAR, Position};
use std::time::{Duration, Instant};

/// Bump whenever the same number would produce a different puzzle.
pub const PICKER: u32 = 1;
/// The best move must stand clear of the rest, so a try is never lost on a technicality.
const CLEAR: f64 = 0.05;
/// It must also win this much more often than any other move. A lead made of gammons can't be seen.
const CLEAR_WIN: f64 = 0.04;
/// What the natural-looking move must cost.
const TRAP: f64 = 0.08;
/// Fewer moves could be guessed in three tries. More are tiresome to look through.
const MOVES: std::ops::RangeInclusive<usize> = 10..=30;
const TIME_LIMIT: Duration = Duration::from_secs(30 * 60);

/// What makes the right move hard to see. Puzzles take turns, so a week has some of each.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Theme {
    /// Their blot can be hit, but shouldn't be.
    Resist,
    /// Hitting is right, though something else looks better.
    Hit,
    /// The best move leaves more of your blots in danger than the natural one.
    Dare,
}
const THEMES: [Theme; 3] = [Theme::Resist, Theme::Hit, Theme::Dare];

pub fn build(analyst: &Analyst, number: u32) -> Result<Challenge, String> {
    let theme = THEMES[(number as usize - 1) % THEMES.len()];
    let kind = BLOT.kind.bytes().fold(0u64, |h, b| mix(h, b.into()));
    let seed = mix(mix(kind, number.into()), PICKER.into());
    let started = Instant::now();
    for attempt in 0.. {
        if started.elapsed() > TIME_LIMIT {
            break;
        }
        let mut rng = fastrand::Rng::with_seed(mix(seed, attempt));
        let Some(position) = sample_start(analyst, &mut rng) else {
            continue;
        };
        let rolled = roll(&mut rng);
        let shallow = analyst.shallow(&position, &dice(rolled));
        if !MOVES.contains(&shallow.len()) || !suits(&position, &shallow, theme) {
            continue;
        }
        let moves = analyst.deepen(&shallow, rng.u64(..));
        // Both analyses must agree on the answer, and the puzzle must survive the deeper one.
        if moves[0].position != shallow[0].position || !suits(&position, &moves, theme) {
            continue;
        }
        return Ok(Challenge {
            schema: SCHEMA,
            kind: BLOT.kind.into(),
            number,
            date: date_of(number),
            engine: ENGINE.into(),
            generator: PICKER,
            decisions: vec![decision(&position, rolled, &moves)],
        });
    }
    Err(format!("puzzle {number} hit its time limit"))
}

fn suits(before: &Position, moves: &[Move], theme: Theme) -> bool {
    let best = &moves[0];
    let natural = moves
        .iter()
        .max_by(|a, b| appeal(before, &a.position).total_cmp(&appeal(before, &b.position)))
        .unwrap();
    if loss(moves, &moves[1]) < CLEAR || loss(moves, natural) < TRAP {
        return false;
    }
    if moves[1..]
        .iter()
        .any(|m| best.score.win - m.score.win < CLEAR_WIN)
    {
        return false;
    }
    let hits = |m: &Move| hit(before, &m.position) > 0;
    match theme {
        Theme::Resist => !hits(best) && hits(natural),
        Theme::Hit => hits(best) && !hits(natural),
        Theme::Dare => danger(&best.position).0 > danger(&natural.position).0,
    }
}

fn hit(before: &Position, after: &Position) -> i8 {
    before.pip(O_BAR) - after.pip(O_BAR)
}

/// How many blots Red could hit next turn, and how likely that looks at a glance.
fn danger(after: &Position) -> (usize, f64) {
    let mut found = (0, 0.0);
    for at in (1..=24).filter(|&i| after.pip(i) == 1) {
        // Red moves up the board, and comes in from the bar at 0.
        let nearest = (0..at).rev().find(|&i| after.pip(i) < 0).map(|i| at - i);
        let risk = match nearest {
            Some(1..=6) => 1.0,
            Some(7..=11) => 0.4,
            _ => continue,
        };
        found = (found.0 + 1, found.1 + risk);
    }
    found
}

/// Roughly how good a move looks to someone who likes hitting and making points, and dislikes blots.
fn appeal(before: &Position, after: &Position) -> f64 {
    let points: f64 = (1..=24)
        .filter(|&i| after.pip(i) >= 2)
        .map(|i| if (4..=7).contains(&i) { 0.7 } else { 0.4 })
        .sum();
    f64::from(hit(before, after)) + points - 0.5 * danger(after).1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sees_hits_and_danger() {
        // On a roll #1, decision 5: 6-5 can hit on the 1 point.
        let before = decode(".AabB.f.c...Bb..AB.C.BB.a.").unwrap();
        let hitting = decode("AabbB.e.b...Bb..AB.C.BB.a.").unwrap();
        let running = decode(".AabB.f.c...Bc..AB.C.BB...").unwrap();
        assert_eq!((hit(&before, &hitting), hit(&before, &running)), (1, 0));
        // Blots on 1, facing the bar, and on 24, two from the 22 point.
        assert_eq!(danger(&hitting), (2, 2.0));
        assert_eq!(danger(&running), (1, 1.0));
        assert!(appeal(&before, &hitting) > appeal(&before, &running));
    }
}
