//! The challenge file format, and the only place that converts to and from it.
use engine::position::Position;
use serde::{Deserialize, Serialize};

pub const SCHEMA: u32 = 1;
/// A game's challenges live in `public/challenges/<kind>`.
#[derive(Debug, PartialEq)]
pub struct Game {
    pub kind: &'static str,
    pub decisions: usize,
}
pub const ON_A_ROLL: Game = Game {
    kind: "on-a-roll",
    decisions: 8,
};
pub const BLOT: Game = Game {
    kind: "blot",
    decisions: 1,
};
pub const BEAR_OFF: Game = Game {
    kind: "bear-off",
    decisions: 5,
};

/// Bump whenever the same number would produce a different challenge.
pub const GENERATOR: u32 = 1;
pub const ENGINE: &str = "wildbg d000b0e, nets 8c42b06";
/// Challenge 1 of every game belongs to this local date. Changing it renumbers every published challenge.
pub const LAUNCH: &str = "2026-12-24";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Challenge {
    pub schema: u32,
    #[serde(rename = "type")]
    pub kind: String,
    pub number: u32,
    pub date: String,
    pub engine: String,
    pub generator: u32,
    pub decisions: Vec<Decision>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Decision {
    /// Position before the roll is played, from the player's point of view.
    pub position: String,
    pub dice: [u8; 2],
    /// Every legal finished position, best first.
    pub results: Vec<Outcome>,
    /// The computer's roll. Its finished position is the next decision's `position`.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub reply: Option<[u8; 2]>,
}

/// Stored as a list: position, equity in thousandths, win chance in thousandths. Bear off adds
/// how many checkers the turn takes off, and how many of the opponent's 36 rolls can then hit.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(from = "Row", into = "Row")]
pub struct Outcome {
    pub position: String,
    pub equity: i32,
    pub win: i32,
    pub bear: Option<Bear>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bear {
    pub off: u8,
    pub shots: u8,
}

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum Row {
    Plain(String, i32, i32),
    Bear(String, i32, i32, u8, u8),
}

impl From<Row> for Outcome {
    fn from(row: Row) -> Self {
        let (position, equity, win, bear) = match row {
            Row::Plain(position, equity, win) => (position, equity, win, None),
            Row::Bear(p, equity, win, off, shots) => (p, equity, win, Some(Bear { off, shots })),
        };
        Self {
            position,
            equity,
            win,
            bear,
        }
    }
}

impl From<Outcome> for Row {
    fn from(o: Outcome) -> Self {
        match o.bear {
            None => Row::Plain(o.position, o.equity, o.win),
            Some(b) => Row::Bear(o.position, o.equity, o.win, b.off, b.shots),
        }
    }
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Index {
    pub schema: u32,
    #[serde(rename = "type")]
    pub kind: String,
    pub launch: String,
    pub last: u32,
}

/// 26 characters, the opponent's bar first and the player's bar last. `.` is empty,
/// `a` to `o` are 1 to 15 of the player's checkers, `A` to `O` the opponent's.
pub fn encode(p: &Position) -> String {
    (0..26)
        .map(|i| match p.pip(i) {
            0 => '.',
            n if n > 0 => (b'a' + n as u8 - 1) as char,
            n => (b'A' + (-n) as u8 - 1) as char,
        })
        .collect()
}

pub fn decode(s: &str) -> Result<Position, String> {
    if s.len() != 26 {
        return Err(format!("position {s:?} is not 26 characters"));
    }
    let mut pips = [0i8; 26];
    for (pip, c) in pips.iter_mut().zip(s.bytes()) {
        *pip = match c {
            b'.' => 0,
            b'a'..=b'o' => (c - b'a' + 1) as i8,
            b'A'..=b'O' => -((c - b'A' + 1) as i8),
            _ => return Err(format!("bad character in position {s:?}")),
        };
    }
    Position::try_from(pips).map_err(String::from)
}

/// Days since 1970-01-01 for a proleptic Gregorian date.
pub fn days(date: &str) -> Result<i64, String> {
    let bad = || format!("bad date {date:?}");
    let parts: Vec<i64> = date
        .split('-')
        .map(|p| p.parse().map_err(|_| bad()))
        .collect::<Result<_, _>>()?;
    let [y, m, d] = parts[..] else {
        return Err(bad());
    };
    let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let n = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + (153 * m + 2) / 5 + d - 1 - 719468;
    if from_days(n) == date {
        Ok(n)
    } else {
        Err(bad())
    }
}

pub fn from_days(n: i64) -> String {
    let z = n + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

pub fn date_of(number: u32) -> String {
    from_days(days(LAUNCH).unwrap() + i64::from(number) - 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_count_calendar_days() {
        assert_eq!(days("1970-01-01"), Ok(0));
        assert_eq!(date_of(1), LAUNCH);
        assert_eq!(date_of(9), "2027-01-01");
        assert_eq!(from_days(days("2028-02-28").unwrap() + 1), "2028-02-29");
        assert!(days("2027-02-29").is_err());
        assert!(days("soon").is_err());
    }

    #[test]
    fn positions_round_trip() {
        let s = encode(&engine::position::STARTING);
        assert_eq!(s, ".B....e.c...Ee...C.E....b.");
        assert_eq!(decode(&s).unwrap(), engine::position::STARTING);
        assert!(decode("oo........................").is_err());
        assert!(decode("é").is_err());
    }
}
