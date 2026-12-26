# The fast engine

A small network of our own that knows how people play fast chess: which move, how long they think, who wins. Trained on 1.4 million real games with both ratings and both clocks. It plays a whole game in about a hundredth of a second, so it can run the Clone League on our server and help the masters' clones when they have seconds left.

| File | What it does |
| --- | --- |
| `chess.h`, `flash.h` | the rules of chess, the network and what it is told about a position |
| `roll.c` | plays games; compiled to `site/engine/flash-2.wasm` (browser) and `worker/engine/league.wasm` (server) |
| `mind.h` | one person inside the engine: openings, habits, pace. Learned from their games in about a second |
| `sight.h` | a short look ahead that only counts pieces and mates, for strong players |
| `pack.py`, `train.c`, `quant.py` | games → flat files → training → `site/models/flash-2.bin` |
| `cal.c`, `scale.c` | do its numbers mean what they say? how far apart are two ratings really? |
| `people.py`, `even.mjs` | the masters and the house clones of the league → `worker/engine/people.bin` |

    W="clang --target=wasm32 -O3 -msimd128 -ffast-math -funroll-loops -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=524288"
    $W -Wl,--initial-memory=41943040 -o ../../site/engine/flash-2.wasm roll.c
    $W -DMAXP=360 -DSMAX=1 -Wl,--initial-memory=12582912 -o ../../worker/engine/league.wasm roll.c

`node tools/league-test.mjs 3 40` plays three days of the league with forty people in a minute and prints the table.
