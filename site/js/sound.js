// hypechess — low-latency sounds (WebAudio) Hypechess's own synthesised sounds (tools/make-sounds.py) (AGPL-3.0-or-later)
import { prefs } from './util.js';
const NAMES = { move: 'Move', capture: 'Capture', low: 'LowTime', notify: 'GenericNotify', start: 'GenericNotify', win: 'Victory', loss: 'Defeat', draw: 'Draw', error: 'Error' };
let ctx = null; const buf = {}; let loading = null;
function init() {
  if (ctx) return loading;
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
  loading = Promise.all(Object.entries(NAMES).map(async ([k, f]) => {
    try { const r = await fetch('sound/' + f + '.mp3'); buf[k] = await ctx.decodeAudioData(await r.arrayBuffer()); } catch (e) {}
  }));
  return loading;
}
// browsers only allow audio after a user gesture: unlock on the first one
['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => { init(); if (ctx && ctx.state === 'suspended') ctx.resume(); }, { once: false, passive: true }));
export function play(name) {
  const vol = prefs.get('volume', 70) / 100; if (!vol) return;
  init(); if (!ctx || !buf[name]) return;
  const src = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = vol; src.buffer = buf[name]; src.connect(g).connect(ctx.destination); src.start(0);
}
// play the right sound for a chess.js move object
// the end-of-game sound for a result: win, loss or draw (aborted games stay quiet)
export function endSound(res) { if (res === 'win' || res === 'loss' || res === 'draw') play(res); }
export function moveSound(mv) { if (!mv) return; play(mv.captured ? 'capture' : 'move'); }
