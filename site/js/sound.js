// Hypechess — sounds (AGPL-3.0-or-later). Every board material has its own set (tools/make-sounds.py); anything can be changed in Settings.
import { prefs, kv } from './util.js';
export const MATERIALS = [['wood', 'Wood'], ['club', 'Club'], ['felt', 'Felt'], ['leather', 'Leather'], ['paper', 'Paper'], ['stone', 'Stone'], ['marble', 'Marble'], ['glass', 'Glass'], ['metal', 'Metal'], ['ice', 'Ice']];
export const LICHESS = [['standard', 'Lichess'], ['piano', 'Piano'], ['nes', 'Retro'], ['futuristic', 'Futuristic'], ['sfx', 'Effects']]; // standard: used with permission, see its PERMISSION.md; the rest AGPL, by Enigmahack
export const WINS = [['WinBig', 'Big'], ['WinArcade', 'Arcade'], ['WinBells', 'Bells'], ['WinShort', 'Short']];
export const EVENTS = [['move', 'Move'], ['capture', 'Capture'], ['check', 'Check'], ['castle', 'Castling'], ['promote', 'Promotion'], ['premove', 'Premove'], ['cancel', 'Premoves cancelled'], ['error', 'Illegal move'], ['low', 'Low on time'], ['start', 'Game start'], ['win', 'Win'], ['loss', 'Loss'], ['draw', 'Draw'], ['chat', 'Chat message'], ['challenge', 'Challenge']];
const OWN = { move: 'Move', capture: 'Capture', check: 'Check', castle: 'Castle', low: 'LowTime', error: 'Error', premove: 'Premove', cancel: 'Cancel' }, TAKES = { Move: 4, Capture: 3 };
const TUNE = { loss: 'Loss', draw: 'Draw', start: 'Start', promote: 'Promote', notify: 'Notify', challenge: 'Challenge', chat: 'Chat', confirm: 'Confirm' };
const LI = { move: 'Move', capture: 'Capture', check: 'Move', castle: 'Move', promote: 'Move', low: 'LowTime', error: 'Error', start: 'GenericNotify', win: 'Victory', loss: 'Defeat', draw: 'Draw' };
export const isMaterial = k => k in OWN, own = s => MATERIALS.some(m => m[0] === s);
const BASE = { set: 'auto', win: 'WinBig', climb: true, vary: true, stereo: true, pitch: 0, bass: 0, bright: 100, room: 0, opp: 80, ev: {} };
// one time: the old choice carries over, except the old defaults, which now follow the board
try { if (prefs.get('soundMig', 0) < 4) { const s = prefs.get('soundSet', 'standard'); if (!prefs.get('snd', null) && LICHESS.slice(1).some(x => x[0] === s)) prefs.set('snd', { set: s }); prefs.set('soundMig', 4); } } catch (e) {}
// one time: the speaker button beside the board used to save "muted" without muting, so the next visit was silent. Undo those
try { if (!prefs.get('volMig', 0)) { if (prefs.get('volume', 70) === 0 && prefs.get('volPrev', 0)) prefs.set('volume', prefs.get('volPrev', 70)); prefs.set('volMig', 1); } } catch (e) {}
const level = () => { const v = +prefs.get('volume', 70); return v >= 0 ? v / 100 : .7; }; // always the saved value, whoever changed it
let C = { ...BASE, ...prefs.get('snd', {}) }, ctx = null, bus = null, moveAt = 0; const packs = {}, files = {}, last = {};
export const soundPrefs = () => C;
export function setSound(p) { C = { ...C, ...p }; prefs.set('snd', C); shape(); warm(); }
export function setEvent(k, p) { setSound({ ev: { ...C.ev, [k]: { ...C.ev[k], ...p } } }); }
export function resetSound() { C = { ...BASE, ev: {} }; prefs.set('snd', C); shape(); warm(); }
export function setVolume(v) { prefs.set('volume', v); }
const board = () => document.documentElement.dataset.mat || 'stone', chosen = () => (C.set === 'auto' ? board() : C.set);
const get = async (dir, f) => { const r = await fetch(new URL(`../sound/${dir}/${f}.mp3?v=6`, import.meta.url)); if (!r.ok) throw new Error(f); return ctx.decodeAudioData(await r.arrayBuffer()); };
function pack(dir) { // everything one set has, loaded once
  if (packs[dir]) return packs[dir]; const P = packs[dir] = {}, names = dir === 'tunes' ? [...Object.values(TUNE), C.win] : own(dir) ? Object.values(OWN).flatMap(f => TAKES[f] ? Array.from({ length: TAKES[f] }, (_, i) => f + (i + 1)) : [f]) : [...new Set(Object.values(LI))];
  let failed = false; // a file that did not arrive is asked for again the next time this set is used, at most every 4 seconds
  Promise.all(names.map(n => get(dir, n).then(b => (P[n.replace(/\d$/, '')] ||= []).push(b)).catch(() => { failed = true; }))).then(() => { if (failed) setTimeout(() => { if (packs[dir] === P) delete packs[dir]; }, 4000); }); return P;
}
function warm() {
  if (!ctx) return; const s = chosen(); pack(s); if (!own(s)) pack('club'); const T = pack('tunes'); if (!T[C.win]) get('tunes', C.win).then(b => { T[C.win] = [b]; }).catch(() => {});
  for (const [k, e] of Object.entries(C.ev)) { if (own(e.s)) pack(e.s); if (e.s === 'file' && !files[k]) kv.get('snd:' + k).then(a => a && ctx.decodeAudioData(a.slice(0))).then(b => { if (b) files[k] = b; }).catch(() => {}); }
}
function shape() { if (!bus) return; bus.low.gain.value = C.bass; bus.top.frequency.value = 900 * 2 ** (C.bright / 100 * 4.4); bus.wet.gain.value = C.room / 100 * .9; }
function init() {
  if (ctx) return; try { ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); } catch (e) { return; }
  const inn = ctx.createGain(), low = ctx.createBiquadFilter(), top = ctx.createBiquadFilter(), wet = ctx.createGain(), hall = ctx.createConvolver(), n = ctx.sampleRate * 1.1 | 0, ir = ctx.createBuffer(2, n, ctx.sampleRate);
  low.type = 'lowshelf'; low.frequency.value = 320; top.type = 'lowpass'; for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 7) * .5; } hall.buffer = ir;
  inn.connect(low).connect(top); top.connect(ctx.destination); top.connect(hall).connect(wet).connect(ctx.destination); bus = { inn, low, top, wet }; shape(); warm();
}
addEventListener('hc:mat', warm);
// browsers only allow audio after a user gesture: unlock on the first one
// (on phones a touch counts only when the finger lifts), and wake it again whenever the browser has paused it
const wake = () => { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); };
['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(ev => addEventListener(ev, () => { init(); wake(); }, { passive: true, capture: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
function sound(b, k, { rate = 1, pan = 0, gain = 1, at = 0 }) {
  const e = C.ev[k] || {}, src = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = level() * gain * (e.v ?? 100) / 100; src.buffer = b; src.playbackRate.value = rate * 2 ** ((C.pitch + (e.p || 0)) / 12);
  let out = src.connect(g); if (pan && C.stereo && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; out = out.connect(p); } out.connect(bus.inn); src.start(at);
}
const pick = (L, k) => { if (!L || !L.length) return null; let i = C.vary ? Math.random() * L.length | 0 : 0; if (C.vary && L.length > 1 && i === last[k]) i = (i + 1) % L.length; last[k] = i; return L[i]; }; // never the same take twice in a row
export function play(k, o = {}) {
  if (typeof o === 'number') o = { rate: o }; if (!level()) return; init(); if (!ctx) return; wake(); const e = C.ev[k] || {}; if (e.s === 'off') return;
  if (e.s === 'file' && files[k]) return sound(files[k], k, o);
  const s = own(e.s) ? e.s : chosen(); if (k === 'win' && !climbs()) o = { ...o, rate: 1 };
  if (!own(s) && LI[k]) return void (pick(pack(s)[LI[k]], k) && sound(pick(pack(s)[LI[k]], k), k, o));
  if (k === 'promote') { const b = pick(pack(s).Move, 'move'); b && sound(b, 'move', o); }
  const b = OWN[k] ? pick(pack(own(s) ? s : 'club')[OWN[k]], k) : pick(pack('tunes')[k === 'win' ? C.win : TUNE[k]], k); if (b) sound(b, k, o);
}
export const climbs = () => C.climb;
// the right sound for a move (a chess.js move, or plain notation such as "Nxf7+"). A premove answers in the same instant as their move:
// two knocks on top of each other sound like a mistake, so the second one waits until the first can be heard
export function moveSound(mv) {
  if (!mv) return; init(); const san = typeof mv === 'string' ? mv : mv.san || '', to = mv.to || (mv.last && mv.last[1]), by = mv.color || mv.by, el = document.querySelector('.hb:not(.view)');
  const k = /=/.test(san) || mv.promotion ? 'promote' : /[+#]/.test(san) ? 'check' : san.startsWith('O-O') ? 'castle' : mv.captured || san.includes('x') ? 'capture' : 'move';
  const theirs = el && by && el.dataset.me && el.dataset.me !== by, x = to ? 'abcdefgh'.indexOf(to[0]) - 3.5 : 0, pan = x / 3.5 * .45 * (el && el.dataset.o === 'black' ? -1 : 1);
  let at = 0; if (ctx) { const t = ctx.currentTime; at = moveAt > t - .062 ? moveAt + .062 : t; if (at > t + .2) at = t; moveAt = at; }
  play(k, { pan, at, gain: theirs ? C.opp / 100 : 1 });
}
export async function setFile(k, f) { // a player's own sound: stays in this browser
  if (f.size > 2e6) throw new Error('That file is over 2 MB.'); init(); const a = await f.arrayBuffer(); let b; try { b = await ctx.decodeAudioData(a.slice(0)); } catch (e) { throw new Error('That file is not a sound this browser can play.'); }
  if (b.duration > 10) throw new Error('Pick a sound under 10 seconds.'); files[k] = b; await kv.set('snd:' + k, a); setEvent(k, { s: 'file' });
}
// ---------- the site's own small sounds: buttons, squares filling up, right answers. They follow the board you play on ----------
const ui = () => prefs.get('uiSound', true);
// a light knock from the board's material, for pressing things
export function tap(rate = 1.55, gain = .16) { if (!level() || !ui()) return; init(); if (!ctx) return; const s = chosen(), L = pack(own(s) ? s : 'club').Move; if (L && L.length) sound(L[0], 'tap', { rate, gain }); }
// one soft bell: i climbs a five-note scale, so any run of them sounds right together
const SCALE = [0, 2, 4, 7, 9];
export function note(i = 0, { gain = 1, at = 0, long = .34 } = {}) {
  if (!level() || !ui()) return; init(); if (!ctx) return; const t = ctx.currentTime + at, f = 440 * 2 ** ((SCALE[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5)) / 12), out = ctx.createGain(); out.gain.value = .15 * gain * level(); out.connect(ctx.destination);
  for (const [k, g, d] of [[1, 1, long], [2, .32, long * .55], [5.04, .1, .06]]) { const o = ctx.createOscillator(), e = ctx.createGain(); o.frequency.value = f * k; e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(g, t + .004); e.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(e).connect(out); o.start(t); o.stop(t + d + .02); }
}
export const chord = (from = 5) => [0, 2, 4, 5].forEach((n, i) => note(from + n, { at: i * .055, long: .6, gain: .9 }));
export const blip = (n = 1) => note(Math.min(n, 14) - 1); // a right answer; it climbs while you keep a run going
// ---------- the big moments of the modes: made here from noise and a few tones, no files ----------
const quiet = () => { if (!level()) return true; init(); return !ctx || (wake(), false); };
export function bang() {
  if (quiet()) return; const t = ctx.currentTime, n = ctx.sampleRate * .9 | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 7);
  const src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = b; low.type = 'lowpass'; low.frequency.setValueAtTime(4200, t); low.frequency.exponentialRampToValueAtTime(160, t + .5); g.gain.value = .85 * level(); src.connect(low).connect(g).connect(ctx.destination); src.start(t);
  const o = ctx.createOscillator(), e = ctx.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(34, t + .45); e.gain.setValueAtTime(.9 * level(), t); e.gain.exponentialRampToValueAtTime(.0001, t + .6); o.connect(e).connect(ctx.destination); o.start(t); o.stop(t + .65);
}
// noise through a filter that moves: from -> to hertz over `long` seconds
function hiss(from, to, long, vol, at = 0, type = 'bandpass', q = .8) { const t = ctx.currentTime + at, n = ctx.sampleRate * long | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 1.6; const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + long); g.gain.value = vol * level(); s.connect(f).connect(g).connect(ctx.destination); s.start(t); }
const thud = (hz, vol, at = 0, long = .28) => { const t = ctx.currentTime + at, o = ctx.createOscillator(), e = ctx.createGain(); o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(hz * .35, t + long); e.gain.setValueAtTime(vol * level(), t); e.gain.exponentialRampToValueAtTime(.0001, t + long); o.connect(e).connect(ctx.destination); o.start(t); o.stop(t + long + .02); };
// something blows up: a crack, a long low roll, and bits that come down after it
export function boom() { if (quiet()) return; bang(); hiss(900, 50, 1.3, .75, .02, 'lowpass'); thud(64, 1, 0, .8); for (let i = 0; i < 7; i++) thud(170 + Math.random() * 190, .1 + Math.random() * .1, .3 + Math.random() * .5, .09); }
// a rubber stamp comes down
export function stamp(k = 1) { if (quiet()) return; thud(190 * k, .85, 0, .2); hiss(2600 * k, 500, .12, .4); thud(82 * k, .5, .015, .32); }
// a secret comes out: a hit that stays in the room, dark for whoever it happened to, bright for whoever did it
export function sting(good = true) {
  if (quiet()) return; const t = ctx.currentTime; thud(good ? 96 : 72, 1, 0, .75); hiss(good ? 7000 : 3200, 180, .7, .42, 0, 'lowpass');
  const out = ctx.createGain(), low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.setValueAtTime(good ? 3800 : 1500, t); low.frequency.exponentialRampToValueAtTime(good ? 900 : 180, t + 1.2); out.gain.setValueAtTime(.0001, t); out.gain.exponentialRampToValueAtTime((good ? .13 : .22) * level(), t + .012); out.gain.exponentialRampToValueAtTime(.0001, t + (good ? .9 : 1.3)); low.connect(out).connect(ctx.destination);
  for (const f of good ? [196, 293.7, 392, 493.9, 587.3] : [55, 77.8, 110, 116.5]) for (const d of [-4, 5]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(low); o.start(t); o.stop(t + 1.35); }
}
// a heart that beats once: two low knocks
export function heart() { if (quiet()) return; thud(62, .95, 0, .17); thud(52, .75, .16, .2); }
// nightfall: one deep bell far away
export function gong(k = 1) { if (quiet()) return; const t = ctx.currentTime, out = ctx.createGain(); out.gain.setValueAtTime(.0001, t); out.gain.exponentialRampToValueAtTime(.3 * k * level(), t + .02); out.gain.exponentialRampToValueAtTime(.0001, t + 2.4); out.connect(ctx.destination); for (const [f, g] of [[98, 1], [147.500, .5], [233, .34], [311, .2], [466, .1]]) { const o = ctx.createOscillator(), e = ctx.createGain(); o.frequency.value = f; e.gain.value = g; o.connect(e).connect(out); o.start(t); o.stop(t + 2.5); } }
export function thunder() { if (quiet()) return; hiss(5200, 300, .16, .6, 0, 'highpass'); hiss(420, 60, 1.5, .6, .05, 'lowpass'); thud(58, .8, .04, .7); }
// somebody talks without words: a few short tones, higher or lower for everyone of them. n: how many · hz: how high · soft: the kind of tone
let mouth = 0;
export function babble(n, { hz = 300, kind = 'triangle', gap = .072, gain = 1 } = {}) { if (!level() || !ui() || !prefs.get('voices', true)) return; init(); if (!ctx) return; wake(); const t0 = ctx.currentTime, my = ++mouth, out = ctx.createGain(), low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 2400; out.gain.value = .11 * gain * level(); low.connect(out).connect(ctx.destination); for (let i = 0; i < Math.min(n, 13); i++) { const t = t0 + i * gap * (.85 + Math.random() * .3), o = ctx.createOscillator(), e = ctx.createGain(); o.type = kind; const f = hz * 2 ** ((Math.random() * 7 - 3) / 12); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * (i % 3 ? .9 : 1.16), t + gap * .8); e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(1, t + .008); e.gain.exponentialRampToValueAtTime(.0001, t + gap * .95); o.connect(e).connect(low); o.start(t); o.stop(t + gap); } return my; }
// something is wrong for a moment: a scrap of static and a tone that slides the wrong way. Never loud
export function creak(k = 1) { if (quiet()) return; hiss(3200, 700, .1 + .05 * k, .2, 0, 'bandpass', 3); const t = ctx.currentTime, o = ctx.createOscillator(), o2 = ctx.createOscillator(), e = ctx.createGain(); o.type = 'sawtooth'; o2.type = 'square'; o.frequency.setValueAtTime(48, t); o.frequency.linearRampToValueAtTime(74, t + .2); o2.frequency.setValueAtTime(51.500, t); o2.frequency.linearRampToValueAtTime(69, t + .2); e.gain.setValueAtTime(.0001, t); e.gain.linearRampToValueAtTime(.12 * level() * k, t + .12); e.gain.linearRampToValueAtTime(.0001, t + .21); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; o.connect(f); o2.connect(f); f.connect(e).connect(ctx.destination); o.start(t); o2.start(t); o.stop(t + .24); o2.stop(t + .24); }
// the lights go out: a short low hit, then static that is cut off
export function slam() { if (quiet()) return; const t = ctx.currentTime, o = ctx.createOscillator(), e = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(34, t + .3); e.gain.setValueAtTime(.0001, t); e.gain.linearRampToValueAtTime(.34 * level(), t + .012); e.gain.exponentialRampToValueAtTime(.0001, t + .5); o.connect(e).connect(ctx.destination); o.start(t); o.stop(t + .52); hiss(2400, 500, .26, .2, .32, 'bandpass', 2); }
// a hum you only notice when it stops. drone(true) while it is night with the other Pawn
let hum = null;
export function drone(on) {
  if (!on) { if (hum) { const H = hum, t = ctx.currentTime; hum = null; H.g.gain.cancelScheduledValues(t); H.g.gain.setTargetAtTime(.0001, t, .25); setTimeout(() => { for (const o of H.o) try { o.stop(); } catch {} H.g.disconnect(); }, 1500); } return; }
  if (hum || quiet()) return; const t = ctx.currentTime, g = ctx.createGain(), f = ctx.createBiquadFilter(), l = ctx.createOscillator(), lg = ctx.createGain(), a = ctx.createOscillator(), b = ctx.createOscillator(), c = ctx.createOscillator(); a.frequency.value = 55; b.frequency.value = 57.300; c.frequency.value = 164; a.type = b.type = 'sawtooth'; c.type = 'sine'; f.type = 'lowpass'; f.frequency.value = 170; f.Q.value = 4; l.frequency.value = .13; lg.gain.value = 60; l.connect(lg).connect(f.frequency); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.05 * level(), t + 3);
  for (const o of [a, b, c]) o.connect(f); f.connect(g).connect(ctx.destination); for (const o of [a, b, c, l]) o.start(t); hum = { g, o: [a, b, c, l] };
}
export function whoosh() { if (quiet()) return; hiss(500, 3400, .3, .16, 0, 'bandpass', 1.4); }
