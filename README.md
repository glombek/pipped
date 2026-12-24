# Pipped

Daily backgammon at **https://pipped.joe.gl**. It installs as an app and works offline.

Pipped is the family. The first game is **On a roll**: eight decisions, the same for everyone, with a score to share with friends. The [build plan](docs/plan.md) has the reasons behind most things here.

## Run it

Needs Node 22.23 or later.

```shell
npm install
npm run dev          # http://localhost:4321/on-a-roll
npm run check        # types
npm test             # rules, scoring, sharing, dates, every challenge file
npx playwright install chromium && npm run test:e2e
```

## Challenges

`generator/` is a Rust tool that plays and analyses positions with wildbg, then writes `public/challenges/on-a-roll/<number>.json`. The site itself never runs an engine.

```shell
cd generator && cargo build --release && cd ..
./generator/target/release/pipped-generator generate --ahead 90 --today 2027-01-01
./generator/target/release/pipped-generator validate
npm run test:engine  # compares the app's rules with wildbg's over 100,000 positions
```

**Blot** (`/blot`) is a trial of a second game: one position and three tries. Its ten puzzles are in `public/challenges/blot-trial`, all open at once, and nothing links to it yet. Add `--game blot` to either command to work on them.

Upcoming answers can be read in this repository. That's accepted. **Never change a challenge once its day is near**: CI refuses it.

## Workflows

- **CI** checks pull requests.
- **Deploy** publishes `main` to GitHub Pages. In the repository's settings, the Pages source must be **GitHub Actions**.
- **Generate challenges** runs weekly, keeps 90 days ready, and fails if fewer than 30 are left.

## Adding a game

Each game gets its own page in `src/pages` (so its own address, title and preview image), its own folder of challenges and its own numbering. The board, rules, scoring and sharing are there to reuse.

## Licences

No licence has been chosen for this project's own code. wildbg and the Gabarito typeface keep theirs: see `public/licences.txt`.
