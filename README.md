<img src="site/img/logo.svg" alt="" width="64">

# hypechess

The code of [hypechess.pro](https://hypechess.pro): a trainer for bullet and hyperbullet chess. No build step. What you see here is what runs.

- **Train**: one button. It reads your chess.com or Lichess games, finds what costs you the most, and gives you those positions with the clock running.
- **Clone**: type a name and play a computer with that player's openings, speed and mistakes.
- **Analysis**: your games with Stockfish on every move.
- **Profile**: your ratings and your last games.

## Change the site

In the browser: open [github.dev/0tix0/hypechess](https://github.dev/0tix0/hypechess), change a file, press the branch sign on the left, then *Commit & Push*.

In VS Code: get the code with *Git: Clone*, then press `Ctrl+Shift+B`:

| | |
|---|---|
| See the site | your own copy at `http://localhost:8800`, it follows every file you save |
| Put it online | sends your changes to hypechess.pro, in about a minute |
| Take back the last change | the site goes back to how it was |
| Get the newest version | brings in changes made somewhere else |

This needs [Git](https://git-scm.com) and [Python](https://www.python.org). Every change is checked first ([publish.yml](.github/workflows/publish.yml)). One that would stop the site is taken back by itself.

To try accounts and the dashboard without touching the real ones, run these two with Node 24 and open `http://localhost:8810`. An account named `boss` is the owner there.

```
node tools/local-api.mjs
node tools/dev-server.mjs
```

## Where things are

| Folder | What is in it |
|---|---|
| `site/js/views` | one file for every page |
| `site/js/train` | the trainer: what to practise, when, and in which order |
| `site/js/brain`, `site/models` | the clones |
| `site/js/review`, `site/engine` | analysis and Stockfish |
| `site/css/app.css` | the look. The colours are at the top |
| `content/pages` | the privacy and terms texts |
| `worker/src` | the server on Cloudflare: accounts, saved training, visits, the dashboard |
| `tools/check` | the checks that run on every change |
| `tools`, `pipeline` | how the models, the clones and the nightly analysis are made |

## Licence

[AGPL-3.0-or-later](LICENSE). Pieces, sounds, fonts, the engine and the data keep their own licences, listed on the [About page](https://hypechess.pro/about). The sounds are used with permission from Lichess for this site only: if you run your own copy, replace them.
