<img src="site/img/logo.svg" alt="Hypechess logo" width="72">

# Hypechess

The code of [hypechess.pro](https://hypechess.pro): a free chess site for people who play fast. Trainer for 30-second and 1-minute chess, clones of real players, modes with one changed rule, game review. No build step: what you see here is what runs.

## Change the site

**In the browser:** open [github.dev/0tix0/hypechess](https://github.dev/0tix0/hypechess), change a file, press the branch sign on the left, then *Commit & Push*.

**In VS Code:** get the code with *Git: Clone*, then press `Ctrl+Shift+B`:

| | |
|---|---|
| See the site | your own copy at `http://localhost:8800`, it follows every file you save |
| Put it online | sends your changes to hypechess.pro, in about a minute |
| Take back the last change | the site goes back to how it was |
| Get the newest version | brings in changes made somewhere else |

This needs [Git](https://git-scm.com) and [Python](https://www.python.org), nothing else. Every change is checked first ([publish.yml](.github/workflows/publish.yml)); one that would stop the site is taken back by itself.

## Where things are

| Folder | What is in it |
|---|---|
| `site/js/views` | one file for every page |
| `site/js` | what the pages share: board, sounds, accounts |
| `site/js/brain`, `site/engine` | the computer players and clones |
| `site/js/admin` | the owner's dashboard |
| `site/css` | the look. The colours are at the top of `app.css` |
| `content` | guides and the About, Privacy and Terms texts |
| `worker/src` | the server on Cloudflare: accounts, games, everything stored |
| `tools`, `pipeline` | makes puzzles, sounds, clones and pages |

## Licence

[AGPL-3.0-or-later](LICENSE). Piece sets, sounds and data keep their own licences, listed on the [About page](https://hypechess.pro/about).
