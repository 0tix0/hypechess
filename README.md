# hypechess

A personal hyperbullet (30-second chess) training platform built from your own games.

It reads your games from the chess.com Published-Data API (or any PGN file, such as a Lichess export). It analyses them with Stockfish and turns your own leaks into drills.

| Page | What it does |
|---|---|
| **Home** | Profile, sync, today's session against your stop rules, this week's focus (picked from your worst leak), and in-browser engine analysis |
| **Leaks** | Clock race, blunder types, blunder rate by time spent and by clock, loss causes, conversion and flagging, tricks, openings, tilt, time of day, opponents |
| **Games** | Every game, with filters for thrown wins, swindles and stalemates. Hyperbullet-aware review shows an eval and clock graph, time per move, premoves, key moments and a verdict. You can add any position to your drills |
| **Drills** | Threat scan, safe squares, recapture check and a punish deck (spaced repetition), all built from positions in your own games |
| **Convert** | Your real won positions vs a defending engine, mate sprints with stalemate traps, and sparring vs a bullet-speed bot |
| **Openings** | Your opening tree (score and seconds spent per move) and a shell speedrun against your real opponents' replies |
| **Playbook** | Your rules, with your own numbers beside them |

## Run it

It is a static site with no build step. The `site/` folder is the whole website.

- **Locally:** `cd site && python3 -m http.server 8000`, then open http://localhost:8000
- **Free hosting:** Cloudflare Pages. Connect this repo, set Framework preset to None, leave the build command empty, and set the output directory to `site`.

## Nightly analysis

`.github/workflows/nightly.yml` runs `pipeline/build.py` every night. It:

1. pulls new games for the users in `pipeline/config.json`;
2. analyses them with Stockfish (40k nodes per position);
3. commits the results to `site/data/`.

Cloudflare then redeploys automatically. To track another player, add them to `pipeline/config.json`. Anyone can also analyse their own recent games in the browser from the home page.

## Fair play

Use hypechess between games only. It never reads a game in progress. Running any engine while playing rated games breaks chess.com and Lichess rules.

## Credits and license

hypechess is free software under AGPL-3.0-or-later (see `LICENSE`). It uses:

- [chessground](https://github.com/lichess-org/chessground) (GPL-3.0-or-later) for the board;
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2) for the rules;
- [Stockfish 17.1](https://stockfishchess.org) lite WASM build via [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0) as the engine;
- the [chess.com Published-Data API](https://support.chess.com/en/articles/9650547-published-data-api) for game data;
- the Lichess cburnett pieces and brown board (via chessground) for the look.
