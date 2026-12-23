// hypechess — low-latency sounds (WebAudio) (AGPL-3.0-or-later; the Lichess standard set is used with Lichess's permission)
import { prefs } from './util.js';
const NAMES = { move: 'Move', capture: 'Capture', low: 'LowTime', notify: 'GenericNotify', start: 'GenericNotify', win: 'Victory', loss: 'Defeat', draw: 'Draw', error: 'Error',
  challenge: 'NewChallenge', chat: 'NewPM', confirm: 'Confirmation' };
// sounds a set may not have (challenges, chat, confirmations) come from the Lichess standard set, as on Lichess
const EXTRA = new Set(['challenge', 'chat', 'confirm']);
// our own sets also have check, castling and promotion, and several takes of each move so fast play never sounds like a machine
const OWN = new Set(['wood', 'felt', 'stone']), TAKES = { move: 4, capture: 3 }, MORE = { check: 'Check', castle: 'Castle', promote: 'Promote' }, PLAIN = { check: 'move', castle: 'move', promote: 'move' };
let ctx = null; let buf = {}; let loading = null; const last = {};
// sound sets: Lichess standard (default, used with Lichess's permission: site/sound/standard/PERMISSION.md),
// Hypechess's own (tools/make-sounds.py), or one of Lichess's free sets (AGPL, by Enigmahack)
export const SOUND_SETS = [['wood', 'Wood'], ['felt', 'Felt'], ['stone', 'Stone'], ['standard', 'Lichess standard'], ['piano', 'Piano'], ['nes', 'Retro (NES)'], ['futuristic', 'Futuristic'], ['sfx', 'Effects']];
// one-time reset so an older saved choice can't hide the Lichess default
try { if (prefs.get('soundMig', 0) < 2) { prefs.set('soundSet', 'standard'); prefs.set('soundMig', 2); } if (prefs.get('soundSet') === 'hypechess') prefs.set('soundSet', 'wood'); } catch (e) {}
const setName = () => { const s = prefs.get('soundSet', 'standard'); return SOUND_SETS.some(x => x[0] === s) ? s : 'standard'; };
export function setSoundSet(s) { prefs.set('soundSet', s); buf = {}; loading = null; if (ctx) { const c = ctx; ctx = null; try { c.close(); } catch (e) {} } return init(); }
function init() {
  if (ctx) return loading;
  try { ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); } catch (e) { return null; }
  const c = ctx, set = setName(), own = OWN.has(set), b = buf = {}, get = async (k, dir, f) => { try { const r = await fetch(new URL(`../sound/${dir}/${f}.mp3?v=4`, import.meta.url)); if (r.ok) (b[k] ||= []).push(await c.decodeAudioData(await r.arrayBuffer())); } catch (e) {} };
  loading = Promise.all(Object.entries(own ? { ...NAMES, ...MORE } : NAMES).flatMap(([k, f]) => EXTRA.has(k) ? [get(k, 'standard', f)] : own && TAKES[k] ? Array.from({ length: TAKES[k] }, (_, i) => get(k, set, f + (i + 1))) : [get(k, set, f)]));
  return loading;
}
// browsers only allow audio after a user gesture: unlock on the first one
['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => { init(); if (ctx && ctx.state === 'suspended') ctx.resume(); }, { once: false, passive: true }));
export function play(name) {
  const vol = prefs.get('volume', 70) / 100; if (!vol) return;
  init(); if (!ctx) return; const L = buf[name] || buf[PLAIN[name]]; if (!L) return;
  let i = Math.floor(Math.random() * L.length); if (L.length > 1 && i === last[name]) i = (i + 1) % L.length; last[name] = i; // never the same take twice in a row
  const src = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = vol; src.buffer = L[i]; src.connect(g).connect(ctx.destination); src.start(0);
}
// play the right sound for a chess.js move object
// the end-of-game sound for a result: win, loss or draw (aborted games stay quiet)
export function endSound(res) { if (res === 'win' || res === 'loss' || res === 'draw') play(res); }
// (also takes plain notation such as "Nxf7+"); check, castling and promotion have their own sound in our sets, a normal one in the others
export function moveSound(mv) {
  if (!mv) return; const san = typeof mv === 'string' ? mv : mv.san || '', takes = !!mv.captured || san.includes('x');
  const k = OWN.has(setName()) ? (/=/.test(san) || mv.promotion ? 'promote' : /[+#]/.test(san) ? 'check' : san.startsWith('O-O') ? 'castle' : '') : '';
  play(k || (takes ? 'capture' : 'move'));
}
// a short soft tick for a right answer in the speed drills; it climbs while you keep a streak going
export function blip(n = 1) {
  const vol = prefs.get('volume', 70) / 100; if (!vol) return; init(); if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime; o.type = 'triangle'; o.frequency.value = 520 * Math.pow(2, Math.min(n, 14) / 12);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.1);
}
