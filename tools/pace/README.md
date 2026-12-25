# Where the clock goes

The programs behind `site/data/pace.json` and `site/data/race/*.json`: how long players of each rating take for each kind of
move, measured on 176,853 rated 30-second and 356,653 rated 1-minute games from chess.com, and the positions the trainer uses.

- `feat.cpp`, `feat2.cpp` read the games (one JSON a line) and write one row of measurements per player per game
- `table2.py` turns the rows into the table, smoothed over ratings
- `dump.cpp`, `dump2.cpp` pick candidate positions; `filt.py` keeps those where Stockfish agrees what is right
- `slip.py` measures how much players of each rating give away per move

`site/js/pace.js` measures a visitor's own games the same way.
