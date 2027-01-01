# Tournament games

Every game of the [Lichess broadcasts](https://database.lichess.org/#broadcasts) since January 2020, packed so that a browser can search them without a server.

**Licence: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).** The games come from Lichess (lichess.org) and its broadcast database. Changed here: games against engines, other variants, games without names or under eight moves and games sent twice were left out, spellings of a player were joined, and moves were packed. If you pass these files on, name Lichess and keep this licence. The code that reads them is AGPL-3.0-or-later like the rest of the site.

| Files | What is in them |
|---|---|
| `g/<n>.bin` | 512 whole games each, highest rated first. The number of a game is its place in that order |
| `p/<n>.bin` | players: each with all their games and the first 30 half-moves of every one |
| `n/<letters>.bin` | names, by their first two letters |
| `e/<n>.bin` | positions of the first 18 moves that came up at least four times: what was played, the results, the best games |
| `index.json` | how many games, players and events, and up to which month |

Each file is gzip. `g`, `p` and `n` hold a number (length of the text part, 4 bytes), the text part as JSON, and the moves. A move is one byte: its place in the sorted list of legal moves. `site/js/otb/codec.js` reads and writes it, `site/js/otb/db.js` is how the site asks, `tools/otb` makes the files.
