//! Checks challenge files by replaying them. Never generates anything.
use crate::build::dice;
use crate::format::*;
use engine::position::{GameState, Position};
use std::collections::BTreeSet;
use std::path::Path;

pub fn challenge(c: &Challenge, game: &Game, number: u32) -> Result<(), String> {
    let ensure = |ok: bool, message: &str| ok.then_some(()).ok_or_else(|| message.to_string());
    ensure(c.schema == SCHEMA, "unknown schema")?;
    ensure(c.kind == game.kind, "wrong type")?;
    ensure(c.number == number, "number doesn't match the file name")?;
    ensure(c.date == date_of(number), "date doesn't match the number")?;
    ensure(!c.engine.is_empty() && c.generator > 0, "missing versions")?;
    ensure(
        c.decisions.len() == game.decisions,
        "wrong number of decisions",
    )?;
    for (i, d) in c.decisions.iter().enumerate() {
        let place = |e| format!("decision {}: {e}", i + 1);
        decision(d, c.decisions.get(i + 1)).map_err(place)?;
        if *game == BEAR_OFF {
            crate::bear::check(d, i == 0).map_err(place)?;
        } else if d.results.iter().any(|r| r.bear.is_some()) {
            return Err(place("only Bear off counts checkers off and shots".into()));
        }
    }
    Ok(())
}

fn legal(position: &Position, roll: [u8; 2]) -> Result<BTreeSet<String>, String> {
    if roll.iter().any(|d| !(1..=6).contains(d)) {
        return Err("impossible dice".into());
    }
    if position.game_state() != GameState::Ongoing {
        return Err("the game is already over".into());
    }
    let after = position.all_positions_after_moving(&dice(roll));
    Ok(after.iter().map(|p| encode(&p.sides_switched())).collect())
}

fn decision(d: &Decision, next: Option<&Decision>) -> Result<(), String> {
    let expected = legal(&decode(&d.position)?, d.dice)?;
    let listed: BTreeSet<String> = d.results.iter().map(|r| r.position.clone()).collect();
    if listed.len() != d.results.len() {
        return Err("a result is listed twice".into());
    }
    if listed != expected {
        return Err(format!(
            "{} legal results, but {} listed",
            expected.len(),
            listed.len()
        ));
    }
    if expected.len() < 2 {
        return Err("forced turn".into());
    }
    if !d.results.is_sorted_by(|a, b| a.equity >= b.equity) {
        return Err("results aren't best first".into());
    }
    if d.results
        .iter()
        .any(|r| r.equity.abs() > 3000 || !(0..=1000).contains(&r.win))
    {
        return Err("impossible score".into());
    }
    match (d.reply, next) {
        (None, None) => Ok(()),
        (Some(reply), Some(next)) => {
            let theirs = decode(&d.results[0].position)?.sides_switched();
            let wanted = encode(&decode(&next.position)?.sides_switched());
            legal(&theirs, reply)?
                .contains(&wanted)
                .then_some(())
                .ok_or_else(|| "the computer's reply isn't legal".into())
        }
        _ => Err("a reply is missing, or there is one after the last decision".into()),
    }
}

pub fn read<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
}

/// The index and every file, with no gaps and nothing extra. Returns the last number.
pub fn folder(dir: &Path, game: &Game) -> Result<u32, String> {
    let index: Index = read(&dir.join("index.json"))?;
    if index.schema != SCHEMA || index.kind != game.kind || index.launch != LAUNCH {
        return Err("index.json doesn't match this generator".into());
    }
    let mut names: BTreeSet<String> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .map(|f| f.map(|f| f.file_name().to_string_lossy().into_owned()))
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    names.remove("index.json");
    let mut rounds = vec![];
    for number in 1..=index.last {
        let name = format!("{number}.json");
        let round = read(&dir.join(&name))?;
        challenge(&round, game, number).map_err(|e| format!("{name}: {e}"))?;
        names.remove(&name);
        rounds.push(round);
    }
    if *game == BEAR_OFF {
        crate::bear::check_repeats(&rounds)?;
    }
    if let Some(extra) = names.first() {
        return Err(format!("{extra} isn't covered by index.json"));
    }
    Ok(index.last)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Challenge {
        read(Path::new("../public/challenges/on-a-roll/1.json")).unwrap()
    }

    #[test]
    fn accepts_a_real_challenge() {
        assert_eq!(challenge(&sample(), &ON_A_ROLL, 1), Ok(()));
    }

    #[test]
    fn rejects_broken_ones() {
        let broken = |change: fn(&mut Challenge)| {
            let mut c = sample();
            change(&mut c);
            challenge(&c, &ON_A_ROLL, 1).unwrap_err()
        };
        assert!(broken(|c| c.date = "2026-12-25".into()).contains("date"));
        assert!(broken(|c| drop(c.decisions.pop())).contains("decisions"));
        assert!(broken(|c| drop(c.decisions[2].results.pop())).contains("legal results"));
        assert!(broken(|c| c.decisions[0].results[1].equity = 2999).contains("best first"));
        assert!(broken(|c| c.decisions[3].dice = [7, 1]).contains("dice"));
        assert!(broken(|c| c.decisions[4].reply = None).contains("reply"));
        assert!(
            broken(|c| c.decisions[1].position = c.decisions[5].position.clone())
                .contains("decision")
        );
    }

    #[test]
    fn checks_what_bear_off_adds() {
        let sample =
            || -> Challenge { read(Path::new("../public/challenges/bear-off/1.json")).unwrap() };
        assert_eq!(challenge(&sample(), &BEAR_OFF, 1), Ok(()));
        let broken = |change: fn(&mut Outcome)| {
            let mut c = sample();
            change(&mut c.decisions[0].results[0]);
            challenge(&c, &BEAR_OFF, 1).unwrap_err()
        };
        assert!(broken(|r| r.bear = None).contains("expected"));
        assert!(broken(|r| r.bear.as_mut().unwrap().shots += 1).contains("expected"));
        assert!(broken(|r| r.bear.as_mut().unwrap().off += 1).contains("expected"));
        // The other games' results stay as they were.
        let mut c = self::sample();
        c.decisions[0].results[0].bear = Some(Bear { off: 0, shots: 0 });
        assert!(challenge(&c, &ON_A_ROLL, 1).is_err());
    }
}
