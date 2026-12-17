# hypechess — roadmap

Done 2026-12-17: Lichess sounds, piece sets + board colours, animation/coords/promotion/volume settings, promotion picker, low-time warning; Fix your blunders (engine-judged, spaced repetition) replaces Threat scan / Safe squares / Punish deck; header username box + #/u/<name> links; auto-analysis for new players; Play the clone; Replay your losses; empty Insights tiles hidden; nightly pull --rebase.

Still to do: live hyperbullet vs humans (needs a Cloudflare Worker with Durable Objects), multi-premove, keyboard move input, mobile pass, deeper audit of Games/Openings/Playbook.

Goal: a site that strong online players and masters would open every day. Board feel comes first; stats come second.

## 1. Full audit (do first)
- Click through every page as a new visitor: start → sync → every tab, mobile + desktop, light + dark.
- Log every bug, dead end, confusing label, slow step and "so what?" stat. Fix all of them before adding features.
- Master's filter: cut anything that's fluff. Every number needs a "why it matters" line and a link to a drill.

## 2. Board feel (it has to be perfect)
- Lichess-grade move feel: drag + click moves, premoves (multi), cancel by right-click, no lag, 60fps.
- Sounds: move, capture, check, castle, low-time, game end (open-source Lichess sound set, AGPL/CC — check license), volume + mute.
- Board/piece themes (Lichess open sets), coordinates, animation speed, auto-queen setting, keyboard input.
- Clock: tenths under 10s, low-time flash, lag compensation.

## 3. Training rebuilt around real moves
- Replace Threat scan with "Fix your blunder": your own blunder positions, you play a move, engine accepts any move within a small loss, then arrow + explanation.
- Every drill: play moves, accept all good moves, show why, retry, spaced repetition.
- Bot levels feel human (time use, realistic mistakes).

## 4. Flexibility
- Username box in the header, switch from any page; shareable links `#/u/<name>`.
- Compare two players; filter by date / colour / opening / result everywhere.

## 5. Unique features
- **Play the clone**: bot built from any chess.com user's games (their openings, move speed, typical mistakes). Scout opponents or play yourself.
- **Replay your losses**: restart from the losing moment with the real clocks.
- **Live hyperbullet vs humans**: Cloudflare Workers + Durable Objects (free tier), anonymous lobby + quick pairing, server-side clocks, basic anti-cheat (move-time + engine-match flags). Biggest piece — build after 1–4.

## 6. Housekeeping
- nightly.yml: `git pull --rebase` before push (earlier sed edit did not apply).
- Remove wrangler.jsonc (site now on Cloudflare Pages).
