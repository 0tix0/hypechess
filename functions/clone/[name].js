// hypechess — the link of a clone, with the name of the player (AGPL-3.0-or-later)
import { page, nameIn } from '../../previews/page.js';
export async function onRequestGet(cx) { const n = nameIn(cx.params.name); return page(cx, '/p/clone', n && [['Play a clone of anyone on chess.com or Lichess', `Play a clone of ${n}`], ['Type a name and play a computer with their openings, their speed and their mistakes. A friend, a rival, or yourself.', `A computer player with the openings, the speed and the mistakes of ${n}, made from public games. Can you beat it?`]]); }
