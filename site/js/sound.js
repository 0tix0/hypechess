// hypechess — low-latency sounds (WebAudio) (AGPL-3.0-or-later; the Lichess standard set is used with Lichess's permission)
import { prefs } from './util.js';
const NAMES = { move: 'Move', capture: 'Capture', low: 'LowTime', notify: 'GenericNotify', start: 'GenericNotify', win: 'Victory', loss: 'Defeat', draw: 'Draw', error: 'Error',
  challenge: 'NewChallenge', chat: 'NewPM', confirm: 'Confirmation' };
// sounds a set may not have (challenges, chat, confirmations) come from the Lichess standard set, as on Lichess
const EXTRA = new Set(['challenge', 'chat', 'confirm']);
let ctx = null; let buf = {}; let loading = null;
// sound sets: Lichess standard (default, used with Lichess's permission: site/sound/standard/PERMISSION.md),
// Hypechess's own, or one of Lichess's free sets (AGPL, by Enigmahack)
export const SOUND_SETS = [['standard', 'Lichess standard'], ['hypechess', 'Hypechess (wood)'], ['piano', 'Piano'], ['nes', 'Retro (NES)'], ['futuristic', 'Futuristic'], ['sfx', 'Effects']];
// one-time reset so an older saved choice can't hide the Lichess default
try { if (prefs.get('soundMig', 0) < 2) { prefs.set('soundSet', 'standard'); prefs.set('soundMig', 2); } } catch (e) {}
const dir = () => { let s = prefs.get('soundSet', 'standard'); if (!SOUND_SETS.some(x => x[0] === s)) s = 'standard'; return s === 'hypechess' ? '/sound/' : `/sound/${s}/`; };
export function setSoundSet(s) { prefs.set('soundSet', s); buf = {}; loading = null; if (ctx) { const c = ctx; ctx = null; try { c.close(); } catch (e) {} } return init(); }
function init() {
  if (ctx) return loading;
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
  loading = Promise.all(Object.entries(NAMES).map(async ([k, f]) => {
    try { const r = await fetch((EXTRA.has(k) ? '/sound/standard/' : dir()) + f + '.mp3?v=3'); buf[k] = await ctx.decodeAudioData(await r.arrayBuffer()); } catch (e) {}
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
// a short soft tick for a right answer in the speed drills; it climbs while you keep a streak going
export function blip(n = 1) {
  const vol = prefs.get('volume', 70) / 100; if (!vol) return; init(); if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime; o.type = 'triangle'; o.frequency.value = 520 * Math.pow(2, Math.min(n, 14) / 12);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.1);
}
