# What a habit costs

The programs behind `site/data/habits.json` and `site/data/mines.json`, measured on 175,758 rated 30-second and 354,933 rated 1-minute games from chess.com.

1. `habits.cpp` (mode `s`) writes one line for every third position: material (free pieces counted), both clocks, who won
2. `fit.py` learns from them how often the side to move wins, for every mix of material and clocks
3. `habits.cpp` (mode `c`) goes through the games again. For every move it asks how much that chance fell, and why: a piece moved to where it is taken, a piece left hanging, a free piece missed, mate in one allowed, time
4. `table.py` turns that into what each habit costs players of every rating
5. `deck.mjs` and `verify.py` pick positions for people without games of their own; Stockfish has to agree with each

`site/js/habits.js` measures a visitor's own games the same way.
