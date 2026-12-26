mod analysis;
mod bear;
mod build;
mod format;
mod puzzle;
mod validate;

use clap::{Parser, Subcommand};
use format::*;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[derive(Parser)]
#[command(about = "Creates and checks Pipped challenges")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Clone, Copy, clap::ValueEnum)]
enum Which {
    OnARoll,
    Blot,
    BearOff,
}

impl Which {
    fn game(self) -> &'static Game {
        match self {
            Which::OnARoll => &ON_A_ROLL,
            Which::Blot => &BLOT,
            Which::BearOff => &BEAR_OFF,
        }
    }

    fn folder(self, dir: Option<PathBuf>) -> PathBuf {
        dir.unwrap_or_else(|| Path::new("public/challenges").join(self.game().kind))
    }
}

#[derive(Subcommand)]
enum Command {
    /// Generate the challenges that are missing. Existing files are never touched.
    Generate {
        #[arg(long, value_enum, default_value_t = Which::OnARoll)]
        game: Which,
        /// Default: the game's folder in public/challenges
        #[arg(long)]
        dir: Option<PathBuf>,
        #[arg(long, default_value = "engine/neural-nets")]
        nets: String,
        /// Generate up to this many days after --today
        #[arg(long, conflicts_with = "to", requires = "today")]
        ahead: Option<i64>,
        #[arg(long)]
        today: Option<String>,
        /// Generate up to this number
        #[arg(long)]
        to: Option<u32>,
        /// Stop starting new challenges after this long. The rest wait for the next run.
        #[arg(long, default_value_t = 240)]
        max_minutes: u64,
    },
    /// Check every file without generating anything
    Validate {
        #[arg(long, value_enum, default_value_t = Which::OnARoll)]
        game: Which,
        /// Default: the game's folder in public/challenges
        #[arg(long)]
        dir: Option<PathBuf>,
        /// Fail unless challenges reach this many days after --today
        #[arg(long, requires = "today")]
        require_ahead: Option<i64>,
        #[arg(long)]
        today: Option<String>,
    },
    /// Measure how often self-play supplies Bear off positions, and print unfiltered decisions as JSON lines
    BearStudy {
        #[arg(long, default_value_t = 1000)]
        games: u64,
        #[arg(long, default_value_t = 1)]
        seed: u64,
        /// Analyse at most this many decisions
        #[arg(long, default_value_t = 0)]
        decisions: usize,
        /// Play every move out, instead of only looking one roll ahead
        #[arg(long)]
        deep: bool,
        #[arg(long, default_value = "engine/neural-nets")]
        nets: String,
    },
    /// Print random positions, rolls and legal results, to check the app's rules against
    Fixtures {
        #[arg(long, default_value_t = 1000)]
        count: usize,
        #[arg(long, default_value_t = 1)]
        seed: u64,
        /// With a folder of networks, also print what each position is worth: at a glance, then one roll on
        #[arg(long)]
        nets: Option<String>,
    },
}

fn main() {
    if let Err(e) = run(Cli::parse().command) {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

fn number_on(date: &str) -> Result<i64, String> {
    Ok(days(date)? - days(LAUNCH)? + 1)
}

fn run(command: Command) -> Result<(), String> {
    match command {
        Command::Generate {
            game,
            dir,
            nets,
            ahead,
            today,
            to,
            max_minutes,
        } => {
            let last = match (to, ahead, today) {
                (Some(to), ..) => to,
                (_, Some(ahead), Some(today)) => (number_on(&today)? + ahead).max(1) as u32,
                _ => return Err("give --to, or --ahead with --today".into()),
            };
            let limit = Duration::from_secs(max_minutes * 60);
            generate(game, &game.folder(dir), &nets, last, limit)
        }
        Command::Validate {
            game,
            dir,
            require_ahead,
            today,
        } => {
            let last = validate::folder(&game.folder(dir), game.game())?;
            println!("{last} challenges are valid, up to {}", date_of(last));
            if let (Some(ahead), Some(today)) = (require_ahead, today) {
                let left = i64::from(last) - number_on(&today)?;
                if left < ahead {
                    return Err(format!("only {left} days of challenges left, need {ahead}"));
                }
            }
            Ok(())
        }
        Command::BearStudy {
            games,
            seed,
            decisions,
            deep,
            nets,
        } => bear::study(
            &analysis::Analyst::load(&nets)?,
            games,
            seed,
            decisions,
            deep,
        ),
        Command::Fixtures { count, seed, nets } => fixtures(count, seed, nets.as_deref()),
    }
}

fn generate(
    which: Which,
    dir: &Path,
    nets: &str,
    last: u32,
    limit: Duration,
) -> Result<(), String> {
    let missing = || (1..=last).filter(|n| !dir.join(format!("{n}.json")).exists());
    if missing().next().is_none() {
        println!("nothing is missing up to {last}");
        return Ok(());
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let analyst = analysis::Analyst::load(nets)?;
    let started = Instant::now();
    let mut tally = bear::Tally::default();
    for number in missing() {
        if started.elapsed() > limit {
            println!("stopping early at the time limit");
            break;
        }
        let begun = Instant::now();
        let challenge = match which {
            Which::OnARoll => build::build(&analyst, number)?,
            Which::Blot => puzzle::build(&analyst, number)?,
            Which::BearOff => {
                // Bear off never asks the same thing twice, so a round depends on the ones before it.
                let earlier: Vec<Challenge> = (1..number)
                    .map(|n| validate::read(&dir.join(format!("{n}.json"))))
                    .collect::<Result<_, _>>()?;
                bear::build(&analyst, number, &earlier, &mut tally)?
            }
        };
        validate::challenge(&challenge, which.game(), number)?;
        let json = serde_json::to_string(&challenge).map_err(|e| e.to_string())? + "\n";
        write_new(&dir.join(format!("{number}.json")), &json)?;
        write_index(dir, which.game())?;
        println!(
            "{number}: {:.1}s, {} bytes, {} results",
            begun.elapsed().as_secs_f32(),
            json.len(),
            challenge
                .decisions
                .iter()
                .map(|d| d.results.len())
                .sum::<usize>()
        );
        if let Which::BearOff = which {
            println!("so far: {tally}");
        }
    }
    write_index(dir, which.game())
}

/// Written after every challenge, so a run that is cut short still leaves a consistent folder.
fn write_index(dir: &Path, game: &Game) -> Result<(), String> {
    let reached = (1..)
        .take_while(|n| dir.join(format!("{n}.json")).exists())
        .last()
        .unwrap_or(0);
    let index = Index {
        schema: SCHEMA,
        kind: game.kind.into(),
        launch: LAUNCH.into(),
        last: reached,
    };
    let json = serde_json::to_string(&index).map_err(|e| e.to_string())? + "\n";
    std::fs::write(dir.join("index.json"), json).map_err(|e| e.to_string())
}

/// Written beside the target and linked into place, so a file is whole or absent and never replaced.
fn write_new(path: &Path, text: &str) -> Result<(), String> {
    let partial = path.with_extension("partial");
    std::fs::write(&partial, text).map_err(|e| e.to_string())?;
    let linked = std::fs::hard_link(&partial, path).map_err(|e| format!("{}: {e}", path.display()));
    std::fs::remove_file(&partial).map_err(|e| e.to_string())?;
    linked
}

fn fixtures(count: usize, seed: u64, nets: Option<&str>) -> Result<(), String> {
    use engine::position::{GameState, STARTING};
    use std::io::Write;
    let mut rng = fastrand::Rng::with_seed(seed);
    let mut out = std::io::BufWriter::new(std::io::stdout().lock());
    let mut position = STARTING;
    let analyst = nets.map(analysis::Analyst::load).transpose()?;
    // Random legal play reaches bars, blocks, races and bear-offs that sensible play rarely does.
    for _ in 0..count {
        let roll = [rng.u8(1..=6), rng.u8(1..=6)];
        let after = position.all_positions_after_moving(&build::dice(roll));
        let mut results: Vec<String> = after.iter().map(|p| encode(&p.sides_switched())).collect();
        results.sort();
        results.dedup();
        let mut line = format!(
            "{} {}{} {}",
            encode(&position),
            roll[0],
            roll[1],
            results.join(",")
        );
        if let Some(analyst) = &analyst {
            let (glance, ahead) = analyst.worth(&position);
            line += &format!(" {glance:.5} {ahead:.5}");
        }
        writeln!(out, "{line}").map_err(|e| e.to_string())?;
        position = after[rng.usize(0..after.len())];
        if position.game_state() != GameState::Ongoing {
            position = STARTING;
        }
    }
    Ok(())
}
