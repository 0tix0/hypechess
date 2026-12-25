// Hypechess — the film studio: what the camera sees at every moment. One bar is four beats; everything is cut on the beat of score.js (AGPL-3.0-or-later)
import { place, V } from './gl.js';

export const BPM = 140, BEAT = 60 / BPM, BEATS = 28, LEN = BEATS * BEAT;
const TALL = { P: 1.25, N: 1.75, B: 1.95, R: 1.6, Q: 2.25, K: 2.45 }, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = x => { x = clamp(x); return x * x * (3 - 2 * x); }, out = (x, p = 3) => 1 - (1 - clamp(x)) ** p, inn = (x, p = 3) => clamp(x) ** p, lerp = (a, b, t) => a + (b - a) * t, ramp = (x, a, b) => clamp((x - a) / (b - a)), pulse = (x, w) => (x < 0 ? 0 : Math.exp(-x / w));
const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }, wob = (t, i) => Math.sin(t * 1.9 + i * 3.1) * .5 + Math.sin(t * 3.7 + i * 7.7) * .3 + Math.sin(t * 7.3 + i * 1.3) * .2;
const FLY = 3.0, HIT = 3.62; // the great moment, in seconds after it starts: it leaves the square, it lands

// ---------- the words ----------
const NAME = { P: 'PAWN', N: 'KNIGHT', B: 'BISHOP', R: 'ROOK', Q: 'QUEEN', K: 'KING' };
export function wordsOf(S) {
  const a = S.acts[S.key], me = S.men[a.m], it = NAME[me.k], prey = a.took.map(i => S.men[i]).sort((x, y) => TALL[y.k] - TALL[x.k])[0], gone = prey ? NAME[prey.k] : '';
  const W = {
    'traitor': { hook: ['THEIR ' + it, 'WORKS', 'FOR ME'], turn: 'NOW.', hit: gone ? gone + ' GONE' : 'TRAITOR', mode: 'TRAITOR', rule: ['One of their pieces', 'secretly works for you'] },
    'undercover-queen': { hook: ['THIS IS', 'NOT', 'A PAWN'], turn: 'SURPRISE', hit: a.what === 'king' ? 'GAME OVER' : 'QUEEN!', mode: 'UNDERCOVER QUEEN', rule: ['One of your pawns', 'is secretly a queen'] },
    'secret-king': { hook: ['ONE OF THESE', 'IS SECRETLY', 'A KING'], turn: 'THIS ONE?', hit: 'FOUND THE KING', mode: 'SECRET KING', rule: ['One of your pieces', 'is secretly a second king'] },
    'ghost': { hook: ['THEY CAN’T', 'SEE', 'MY KNIGHT'], turn: 'BOO.', hit: gone ? gone + ' GONE' : 'GHOST', mode: 'GHOST', rule: ['One of your knights', 'can’t be seen'] },
    'bomb': { hook: ['PLEASE', 'TAKE MY', prey ? NAME[prey.k] : 'PIECE'], turn: 'DO IT.', hit: 'BOOM', mode: 'BOMB', rule: ['One of your pieces', 'is a bomb'] },
    'level-up': { hook: ['EVERY TAKE', 'MAKES IT', 'STRONGER'], turn: 'WATCH', hit: 'LEVEL UP', mode: 'LEVEL UP', rule: ['Take a piece and learn', 'to move like it'] },
    'no-turns': { hook: ['NOBODY', 'WAITS', 'FOR A TURN'], turn: 'WATCH', hit: gone ? gone + ' GONE' : 'GONE', mode: 'NO TURNS', rule: ['Both sides move', 'at the same time'] },
    'powers': { hook: ['CHESS', 'WITH', 'POWERS'], turn: 'WATCH', hit: gone ? gone + ' GONE' : 'GONE', mode: 'POWERS', rule: ['Pick a power', 'every six moves'] },
    'clone': { hook: ['I PLAYED', S.names.op ? String(S.names.op).toUpperCase() : 'MYSELF', 'AS A BOT'], turn: 'WATCH', hit: S.over === 'mate' ? 'CHECKMATE' : gone ? gone + ' GONE' : 'GONE', mode: 'CLONE', rule: ['A bot that plays', 'like any player you name'] },
  };
  return { hook: ['WATCH', 'THIS', 'MOVE'], turn: 'WAIT', hit: S.over === 'mate' ? 'CHECKMATE' : gone ? gone + ' GONE' : 'GONE', mode: 'HYPECHESS', rule: ['Play it yourself', 'in your browser'], ...(W[S.mode] || {}), ...(S.words || {}) };
}

// ---------- the board at a moment g ----------
// moves before the great one take 1 each, the great one starts at g = key and then runs in seconds
export function Film(S, { font = 'Anton' } = {}) {
  const flip = S.hero === 'b', at = s => { const f = s & 7, r = s >> 3; return flip ? [3.5 - f, 0, r - 3.5] : [f - 3.5, 0, 3.5 - r]; }, K = S.key, act = S.acts[K], me = S.men[act.m], A = at(act.a), B = at(act.z), W = wordsOf(S), hero = S.hero;
  const mat = c => (c === hero ? 'w' : 'b'), paint = S.paint || null, real = c => (paint ? mat(c) : c), dir = V.norm(V.sub(B, A)), yaw0 = c => (c === hero ? 0 : Math.PI), secret = S.spies[hero] ?? null, mover = me.c === hero, boom = act.what === 'boom', prey = act.took.map(i => S.men[i]).sort((x, y) => TALL[y.k] - TALL[x.k])[0] || null, star = boom || (S.mode === 'secret-king' && act.what === 'king') ? prey : me, starAt = star === me ? A : B;
  const glow = { traitor: [.35, 2.0, 1.1], king: [2.2, 1.5, .35], queen: [2.2, 1.5, .35], ghost: [.6, .9, 1.6], boom: [2.4, .7, .12] }[act.what] || [2.0, .8, .2], isQ = S.mode === 'undercover-queen' && (act.became === 'Q' || act.what === 'queen'), isK = S.mode === 'secret-king' && act.what === 'king', isG = S.mode === 'ghost' && act.what === 'ghost', isT = act.what === 'traitor';
  function men(g, o = {}) {
    const L = [], st = S.men.map(m => ({ m, p: at(m.at), k: m.k, c: m.c, on: true, y: 0, tilt: 0, dir: 0, sy: 1, bits: null }));
    for (let i = 0; i <= K; i++) {
      const a = S.acts[i], dt = g - i; if (dt < 0 || a.m == null) break; const s = st[a.m], z = at(a.z), from = at(a.a), d = V.norm(V.sub(z, from)), big = i === K, land = big ? HIT : .62, off = big ? FLY : 0, u = ramp(dt, off, land);
      if (u < 1) { const e = big ? inn(u, 1.7) * .9 + u * .1 : ease(u), h = big ? 1.5 + V.len(V.sub(z, from)) * .16 : s.k === 'N' ? 1.1 : .32; s.p = V.mix(from, z, e); s.y = u > 0 ? h * 4 * e * (1 - e) : 0; s.tilt = (big ? .55 : .24) * Math.sin(Math.PI * u) * (u < .5 ? 1 : big ? -.55 : -.6); s.dir = Math.atan2(-d[2], d[0]); if (big) { const c = ramp(dt, FLY - .34, FLY); s.sy = 1 - .16 * Math.sin(Math.PI * c); if (dt > FLY - .3 && u === 0) s.y = 0; } } else { s.p = z; const q = dt - land; s.sy = 1 - (big ? .17 : .1) * Math.exp(-q * 9) * Math.cos(q * 30); if (a.became) s.k = a.became; if (a.turns) s.c = a.turns; }
      for (const [id, f, t] of a.also) { const r = st[id]; const v = ramp(dt, .1, .7); r.p = V.mix(at(f), at(t), ease(v)); r.y = .9 * Math.sin(Math.PI * v); }
      if (dt >= land) for (const id of a.took) { const v = st[id]; if (!v.bits) v.bits = { t: (dt - land) * (big ? 1 : .5), pow: big ? (boom ? 1.5 : 1.12) : .75, hit: V.add(z, [-d[0] * .5, .5, -d[2] * .5]), big }; } if (dt >= land && a.dies && boom) s.bits = { t: dt - land, pow: 1.5, hit: V.add(z, [0, .1, 0]), big: true };
    }
    const dt = g - K, after = dt - HIT;
    for (const s of st) {
      const m = s.m, x = { k: s.k, mat: real(s.c), id: m.id }; let tilt = s.tilt, td = s.dir, spy = m.at === secret && !boom;
      if (after > 0 && !s.bits) { const v = V.sub(s.p, B), l = Math.hypot(v[0], v[2]); if (l > .2) { const q = after - l * .045; if (q > 0) { tilt += (boom ? .5 : .3) / (1 + l) * Math.exp(-q * 4.2) * Math.sin(q * 17); td = Math.atan2(-v[2], v[0]); s.y += .5 / (1 + l * 1.2) * Math.max(0, Math.sin(clamp(q / .24) * Math.PI)); } } }
      if (m === me && !s.bits) {
        const r = ramp(dt, .25, FLY - .5); if (isT) { x.mat = mat(me.c); x.to = mat(hero); x.morph = dt >= FLY - .4 ? 0 : r; x.glow = glow; x.heat = r > 0 && r < 1 ? .25 : 0; if (dt >= FLY - .4) x.mat = x.to; }
        else if (isQ) { const cr = 1.55; if (dt < cr) { x.k = 'P'; x.heat = ramp(dt, .1, cr) * 1.3; x.glow = glow; tilt += .05 * Math.sin(dt * 60) * ramp(dt, .5, cr); td = dt * 9; } else { const q = dt - cr, e = out(q / .5, 4); x.k = 'Q'; x.s = .25 + .75 * e + .1 * Math.sin(clamp(q / .5) * Math.PI); x.heat = Math.max(0, 1 - q * 1.1); x.glow = glow; L.push({ k: 'P', mat: x.mat, M: place({ p: V.add(s.p, [0, 0, 0]), yaw: 0 }), bits: { t: q * .9, pow: .85, hit: V.add(A, [0, .2, 0]), drop: 1 }, id: 'shell' }); } }
        else if (isG) { x.ghost = dt >= HIT ? Math.max(0, 1 - after * 7) : 1; x.show = 1.15; }
        else if (dt > 0 && !boom && !isK) { x.heat = .55 * Math.sin(Math.PI * r); x.glow = glow; } }
      else if (isG && spy) { x.ghost = 1; x.show = 1.15; }
      if (boom && m === prey && !s.bits) { const f = ramp(dt, 0, HIT), beat = .5 + .5 * Math.sin(dt * dt * 7); x.heat = .3 + f * .9 * (.45 + .55 * beat); x.glow = glow; s.sy *= 1 + .05 * beat * f; }
      if (isK && m === prey && !s.bits && dt > 0) { x.heat = 1.1 * ramp(dt, .2, FLY); x.glow = glow; }
      if (o.fall && m.k === 'K' && m.c !== hero && !s.bits) { const f = clamp(o.fall); tilt = 1.52 * (f < .8 ? inn(f / .8, 2) : 1 - .07 * Math.sin((f - .8) / .2 * Math.PI)); td = .6; }
      if (s.bits) { if (!s.bits.big && s.bits.t > .8) continue; x.bits = s.bits; if (boom) { x.heat = Math.max(0, 1 - s.bits.t * .8); x.glow = glow; } s.y = 0; }
      if (o.only && !o.only(m)) continue; x.M = place({ p: [s.p[0], s.y, s.p[2]], yaw: yaw0(m.c) + (m.k === 'N' ? 0 : 0), tilt, dir: td, s: x.s || 1, sy: s.sy }); x.at = s.p; x.y = s.y; x.man = m; L.push(x);
    }
    if (isK && after > 0 && after < 2.6) { const q = after; L.push({ k: 'K', mat: 'w', ghost: 1, gc: [2.1, 1.35, .32], show: 1.3 * clamp(q * 6) * clamp((1.7 - q) / .6), M: place({ p: [B[0], .1 + out(q / 1.6) * .9, B[2]], yaw: q * 2.2, s: .8 }), at: B, y: 0, id: 'crown' }); }
    return L;
  }
  // ---------- fire, sparks, dust ----------
  function puffs(g, t, cam) {
    const L = [], dt = g - K, h = dt - HIT, c = V.add(B, [0, .5, 0]);
    for (let i = 0; i < 46; i++) { const y = (rnd(i) * 5 + t * (.05 + .1 * rnd(i + 9))) % 5; L.push({ p: [(rnd(i + 50) - .5) * 10 + .25 * Math.sin(t * .6 + i), y, (rnd(i + 90) - .5) * 10 + .25 * Math.cos(t * .5 + i * 2)], s: .012 + .014 * rnd(i + 7), c: [.9, .75, .5], a: .55, k: 0 }); }
    if (dt > .2 && dt < HIT && !isG && !boom) { const r = ramp(dt, .2, FLY); for (let i = 0; i < 40; i++) { const q = (rnd(i + 200) + dt * (.5 + rnd(i + 210))) % 1, a = rnd(i + 220) * 6.28 + dt * 2, p = men1(g); L.push({ p: [p[0] + Math.cos(a) * (.55 - q * .25), p[1] + q * 2.2, p[2] + Math.sin(a) * (.55 - q * .25)], s: .025 + .03 * rnd(i), c: glow, a: r * (1 - q) * 1.4, k: 0 }); } }
    if (dt > FLY && dt < HIT + .1) { const p = men1(g); for (let i = 0; i < 26; i++) { const q = i / 26 * .22, w = men1(Math.max(K + FLY, g - q)); L.push({ p: V.add(w, [(rnd(i + 5) - .5) * .4, .5 + rnd(i + 15) * .9, (rnd(i + 25) - .5) * .4]), s: .12 * (1 - q * 3), c: glow, a: .5 * (1 - q * 4), k: 0 }); } }
    if (h > 0) {
      const P = boom ? 1.45 : 1; for (let i = 0; i < 90; i++) { const a = rnd(i + 300) * 6.28, e = rnd(i + 310) * 1.3, sp = (2.5 + 7 * rnd(i + 320)) * P, q = h * (1 - .12 * h), d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], life = .5 + 1.4 * rnd(i + 330); if (h > life) continue; const v = [d[0] * sp, d[1] * sp - 5.5 * h, d[2] * sp], p = [c[0] + d[0] * sp * q, c[1] + d[1] * sp * q - 2.75 * h * h, c[2] + d[2] * sp * q]; if (p[1] < .03) p[1] = .03 + .15 * Math.abs(Math.sin(h * 9 + i)); L.push({ p, s: .022 + .02 * rnd(i), c: [3.2, 1.35, .35], a: 1.4 * (1 - h / life), k: 0, long: 2.5 + 5 * clamp(1 - h), d: V.norm(v) }); }
      if (h < 1.6) for (let i = 0; i < 26; i++) { const a = rnd(i + 400) * 6.28, sp = (.5 + 1.5 * rnd(i + 410)) * P, r = 1 - Math.exp(-h * 5), life = (.30 + .45 * rnd(i + 430)) * (boom ? 1.6 : .85); if (h > life) continue; L.push({ p: [c[0] + Math.cos(a) * sp * r, .25 + (rnd(i + 420) * 1.5 * P) * r + h * .5, c[2] + Math.sin(a) * sp * r], s: (.26 + .55 * rnd(i + 440)) * P * (.45 + r), c: [1, 1, 1], a: (1 - h / life) ** 1.3 * (boom ? .55 : .5), k: 2, r: rnd(i), q: i * 3.1 }); }
      for (let i = 0; i < 22; i++) { const a = rnd(i + 500) * 6.28, r = 1 - Math.exp(-h * 2.6), sp = (1 + 2.6 * rnd(i + 510)) * P; const al = .11 * clamp(h * 5) * clamp((3.2 - h) / 2.6) * (boom ? 1.6 : 1); if (al > .004) L.push({ p: [c[0] + Math.cos(a) * sp * r, .2 + rnd(i + 520) * .9 * r + h * .16, c[2] + Math.sin(a) * sp * r], s: .7 + 1.0 * r * (1 + rnd(i)), c: [.20, .165, .14], a: al, k: 1, r: rnd(i + 3), q: i * 1.7 }); }
      if (h < .5) L.push({ p: c, s: 1.5 * P * (1 + h * 2), c: [2.2, 1.0, .32], a: Math.exp(-h * 11), k: 0 });
    } return L;
  }
  const men1 = g => { const dt = g - K, u = ramp(dt, FLY, HIT), e = inn(u, 1.7) * .9 + u * .1, h = 1.5 + V.len(V.sub(B, A)) * .16; return V.add(V.mix(A, B, e), [0, h * 4 * e * (1 - e), 0]); };

  // ---------- the camera ----------
  const orbit = (to, az, el, d, h = .8) => V.add(V.add(to, [0, h, 0]), [Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d]);
  // from which side can you see it best? no piece in between, and not too far from where we want to be
  function side(to, el, d, h, want, g, hide = []) { const L = men(g).filter(m => m.at && !hide.includes(m.id) && Math.hypot(m.at[0] - to[0], m.at[2] - to[2]) > .3); let best = want, bv = 1e9; for (let i = 0; i < 72; i++) { const az = i / 72 * 6.2832, e = orbit(to, az, el, d, h), T = V.add(to, [0, h * .7, 0]); let v = .55 * (1 - Math.cos(az - want)); for (const m of L) for (let j = 1; j < 14; j++) { const q = V.mix(T, e, j / 14); if (q[1] < TALL[m.k] + .1) { const x = Math.hypot(q[0] - m.at[0], q[2] - m.at[2]); if (x < .62) v += (.62 - x) * (j > 10 ? 2.4 : 1.2); } } if (v < bv) { bv = v; best = az; } } return best; }
  const angle = v => Math.atan2(v[0], v[2]), hs = TALL[star.k], az = {}; const azOf = (k, f) => (az[k] ??= f());
  const s1 = V.add(starAt, [0, 0, 0]), gKey = K + .001, T1 = angle(V.mul(dir, 1));
  const shot = {
    face: (x, d = 2.5, el = .10) => { const a = azOf('face', () => side(starAt, .14, 2.6, hs * .6, 0.5, gKey)), e = orbit(starAt, a + lerp(-.16, .16, x), el + .05 * x, d * lerp(1.12, .92, x), hs * .62); return { eye: e, at: V.add(starAt, [0, hs * .66, 0]), fov: .72, lens: .05 }; },
    low: x => { const a = azOf('low', () => side(starAt, .1, 4.2, hs * .5, Math.PI + .5, gKey)), e = orbit(starAt, a + lerp(.12, -.1, x), .06, lerp(4.6, 3.9, x), .55); return { eye: e, at: V.add(starAt, [0, hs * .75, 0]), fov: .78, lens: .06 }; },
    prey: x => { const h = prey ? TALL[prey.k] : 1.8, a = azOf('prey', () => side(B, .12, 2.9, h * .6, 0, gKey)), e = orbit(B, a + lerp(.25, -.15, x), .34, lerp(4.6, 3.9, x), h * .6); return { eye: e, at: V.add(B, [0, h * .62, 0]), fov: .72, lens: .06, focus: V.len(V.sub(e, B)) }; },
    sweep: x => { const a = lerp(-.95, 1.35, x), e = [Math.sin(a) * lerp(9.2, 7.6, x), lerp(3.2, 8.2, Math.sin(x * Math.PI * .8)), Math.cos(a) * lerp(9.2, 7.6, x)]; return { eye: e, at: [0, .2, 0], fov: lerp(.98, .9, x), lens: .05 }; },
    top: x => ({ eye: [Math.sin(x * 2.2) * .8, lerp(15.5, 13, x), .6], at: [0, 0, 0], fov: .86, lens: .02, roll: lerp(-.35, .25, x), up: [0, 0, -1] }),
    turn: x => { const a = azOf('turn', () => side(starAt, .16, 2.9, hs * .6, T1 + Math.PI + .5, gKey + 1)), k = isQ ? 1.18 : 1, e = orbit(starAt, a + lerp(-.42, .42, ease(x)), lerp(.05, .2, x), lerp(3.4, 2.5, ease(x)) * k, hs * .6); return { eye: e, at: V.add(starAt, [0, hs * (isQ ? lerp(.62, .95, x) : .62), 0]), fov: .8, lens: .05 }; },
    // behind it, over its shoulder, all the way
    chase: g => { const p = men1(g), u = ramp(g - K, FLY - .2, HIT), back = V.mul(dir, -lerp(3.4, 2.3, u)), r = V.norm(V.cross(dir, [0, 1, 0])); return { eye: V.add(V.add(p, back), V.add(V.mul(r, .55), [0, lerp(1.4, 1.35, u), 0])), at: V.add(V.mix(p, B, .55), [0, .7, 0]), fov: lerp(.92, 1.15, u), lens: .03, focus: 2.4 + u, roll: lerp(0, -.12, u) }; },
    // the blow from the side, and around it while time stands still
    hit: (x, off = 0, d = 4.6, el = .16) => { const a = azOf('hit' + off, () => side(B, .2, 4.4, .9, T1 + 1.45 + off, K + HIT - .02, [me.id, prey ? prey.id : -1])); const e = orbit(B, a + lerp(-.75, 1.25, out(x, 1.6)), el + .16 * Math.sin(x * 3), d * lerp(1.12, .98, x), .7); return { eye: e, at: V.add(B, [0, .95, 0]), fov: .92, lens: .035 }; },
    wide: x => { const a = lerp(-.35, .12, x), e = [Math.sin(a) * 9.5, lerp(3.0, 3.8, x), Math.cos(a) * 9.5]; return { eye: e, at: [0, 1.15, 0], fov: .86, lens: .09, focus: 9 }; },
  };
  const beats = [ // [from beat, to beat, camera(x), moment(x), looks]
    [0, 2, x => shot.face(x), x => K - .02 + x * .05, {}],
    [2, 3, x => shot.prey(x), () => K - .02, {}],
    [3, 4, x => shot.low(x), x => K + x * .02, {}],
    [4, 5, x => shot.top(1 - x), x => K * (1 - ease(x)), { rew: 1 }],
    [5, 9, x => (S.long ? shot.sweep(x) : shot.sweep(x)), x => K * Math.min(1, x * 1.06), {}],
    [9, 11.5, x => shot.turn(x), x => K + (FLY - .12) * x, { turn: 1 }],
    [11.5, 12, x => shot.chase(K + FLY - .12 + (HIT - FLY + .12) * inn(x, 1.25)), x => K + FLY - .12 + (HIT - FLY + .12) * inn(x, 1.25), { chase: 1 }],
    [12, 16, x => shot.hit(x), x => K + HIT + (x < .07 ? x / .07 * .30 : .30 + (x - .07) * .95), { hit: 1 }],
    [16, 17, x => shot.hit(x * .4 + .3, 2.2, 3.4, .1), x => K + HIT - .12 + x * .5, { grade: 'green' }],
    [17, 18, x => ({ ...shot.top(0), eye: [B[0] * .6, 9.5 - x, B[2] * .6 + .3], at: [B[0], 0, B[2]], roll: x * .5 - .2 }), x => K + HIT - .12 + x * .55, { grade: 'neg' }],
    [18, 19, x => shot.chase(K + HIT - .3 + x * .3), x => K + HIT - .3 + x * .42, { grade: 'red' }],
    [19, 20, x => shot.hit(.9 - x * .5, -1.2, 5.2, .05), x => K + HIT + .02 + (x % .25) * .9, { grade: 'stut' }],
    [20, 23, x => shot.hit(.2 + x * .5, 0, 6.4, .3), x => K + HIT + .9 + x * .9, { rule: 1 }],
    [23, 28, x => shot.wide(x), x => K + HIT + 3 + x, { end: 1 }],
  ];
  const off = beats.map(s => { if (s[4].rew || s[4].end || s[1] === 9) return []; const L = new Set(), T0 = s[4].hit || s[4].grade || s[4].rule || s[2] === beats[1][2] ? B : s[4].chase ? B : starAt; for (let i = 0; i <= 10; i++) { const x = i / 10, cam = s[2](x), g = s[3](x), T = V.add(s[4].chase ? men1(g) : T0, [0, .7, 0]); for (const m of men(g)) { if (!m.man || m.bits || m.man === me || m.man === prey) continue; const h = TALL[m.k]; for (let j = 0; j < 16; j++) { const q = V.mix(cam.eye, T, j / 16), d = Math.hypot(q[0] - m.at[0], q[2] - m.at[2]); if (q[1] < h + .35 && d < (j < 5 ? .85 : .5) && Math.hypot(m.at[0] - T[0], m.at[2] - T[2]) > .8) { L.add(m.man); break; } } } } return [...L]; });
  const seg = b => beats.find(s => b < s[1]) || beats[beats.length - 1];

  // ---------- the light ----------
  const LIGHT = { key: [-5.5, 11, -3.5], soft: .55, keyC: [1.15, .98, .78], ambU: [.05, .06, .08], ambD: [.03, .024, .018], rimA: [.7, 4.6, 3.1], rimB: [6.4, 2.5, 1.0], bgA: [.050, .066, .072], bgB: [.0035, .004, .0055], squares: [[.58, .42, .24], [.16, .068, .030]], mats: { w: { c: [.62, .52, .37], r: .30, f: .05 }, b: { c: [.030, .024, .023], r: .24, f: .07 } } };
  function scene(t) {
    const b = clamp(t / BEAT, 0, BEATS - 1e-4), s = seg(b), x = (b - s[0]) / (s[1] - s[0]), g = s[3](x), look = s[4], hb = b - 12, cam = { ...s[2](x) }, sh = look.end ? 0 : (hb >= 0 ? pulse(hb * BEAT, .28) * .5 : 0) + (b >= 16 && b < 20 ? pulse((b % 1) * BEAT, .09) * .22 : 0) + (b < 4 || (b >= 5 && b < 9) ? pulse((b % 1) * BEAT, .07) * .05 : 0) + .012;
    cam.eye = V.add(cam.eye, [wob(t * 3, 1) * .03 + sh * .4 * Math.sin(t * 91), wob(t * 3, 2) * .025 + sh * .4 * Math.sin(t * 113 + 1), wob(t * 3, 3) * .03]); if (cam.eye[1] < .18) cam.eye[1] = .18; cam.roll = (cam.roll || 0) + wob(t * 2, 4) * .006 + sh * .12 * Math.sin(t * 77);
    const P = { uBloom: .36, uExp: 1.12, uCA: .003, uVig: .6, uGrain: .045 }, G = look.grade, since = (b - s[0]) * BEAT, q = g - K - HIT; const o = { ...LIGHT, cam, men: men(g, { only: off[beats.indexOf(s)].length ? m => !off[beats.indexOf(s)].includes(m) : null }), puffs: puffs(g, t, cam), post: P };
    for (const m of o.men) if (m.at && V.len(V.sub(cam.eye, m.at)) < 7) m.close = true;
    cam.sy = b < 4 ? .30 : look.turn ? .22 : look.rule ? .34 : look.hit ? .2 : look.end ? .12 : 0;
    if (b < 4 || look.turn || look.chase) { const F = V.sub(cam.eye, cam.at); o.flash = V.add(V.add(cam.at, V.mul(F, .75)), [.9, 1.1, 0]); o.flashC = b < 4 ? V.mul([1.5, 1.35, 1.15], (b >= 2 && b < 3) || me.c !== hero && !boom ? 4.5 : 1) : [.55, .5, .45]; }
    // cuts: a short push, colours apart
    const cut = pulse(since, .05); if (b > .01) { P.uZoom = .10 * cut; P.uCA += .02 * cut; }
    if (look.rew) { P.uGlitch = .8; P.uSat = .25; P.uCA += .012; P.uTint = [.8, 1.05, 1.1]; P.uZoom = .08; } if (b >= 5 && b < 9) { P.uZoom = Math.max(P.uZoom || 0, .03); }
    if (look.turn) { const d = ease(x); o.keyC = V.mul(LIGHT.keyC, 1 - .62 * d); o.bgA = V.mul(LIGHT.bgA, 1 - .5 * d); P.uVig = .6 + .3 * d; P.uSat = 1.12 - .25 * d; o.flashC = V.add([.8, .75, .65], V.mul(glow, .45 * ramp(x, .1, .75) * (1 + .3 * Math.sin(t * 40)))); }
    if (look.chase) { o.keyC = V.mul(LIGHT.keyC, .5); P.uZoom = .06 + .22 * x; P.uCA += .02 * x; P.uVig = .85; }
    if (q > 0) { const f = pulse(q, .10); o.flash = V.add(B, [.5, 1.5, .5]); o.flashC = V.add(V.mul([7, 3.2, 1.1], f * (boom ? 1.2 : 1)), V.mul([1.1, .45, .16], pulse(q, .8))); if (q < 3) { o.shock = q * 5.2; o.shockP = B; } }
    if (look.hit) { P.uFlashA = since < .035 ? 1 : .8 * pulse(since - .035, .05); P.uZoom = .3 * pulse(since, .12); P.uCA = .003 + .05 * pulse(since, .16); P.uWarp = .16 * pulse(since, .25); P.uWarpR = since * 1.5; P.uGlitch = .5 * pulse(since, .1); P.uInv = since > .035 && since < .075 ? 1 : 0; }
    if (G) { if (G === 'green' || G === 'stut') o.puffs = o.puffs.filter(p => p.k !== 2 && p.s < 1.4), o.flashC = V.mul(o.flashC || [0, 0, 0], .3); P.uFlashA = .55 * pulse(since, .03); P.uCA += .012; if (G === 'green') { P.uDuo = 1; P.uDuoA = [.004, .012, .010]; P.uDuoB = [.25, 1, .62]; } if (G === 'neg') { P.uInv = 1; P.uSat = 0; P.uCon = 1.25; } if (G === 'red') { P.uDuo = 1; P.uDuoA = [.02, 0, .004]; P.uDuoB = [1, .16, .08]; P.uZoom = .12; } if (G === 'stut') { P.uCon = 1.3; P.uGlitch = .35 * (x * 4 % 1 < .35 ? 1 : 0); P.uSat = 1.3; } }
    if (look.end) { const d = ease(x * 5); o.keyC = V.mul(LIGHT.keyC, 1 - .45 * d); P.uExp = 1.12 - .3 * d; P.uVig = .85; }
    if (b > 27.6) P.uFlashA = .0;
    // the great word stands in the room, behind the pieces
    if (b >= 12 && b < 16) { const e = out(since / .16, 4), F = V.norm(V.sub(cam.at, cam.eye)), R = V.norm(V.cross(F, [0, 1, 0])), U = V.cross(R, F), D = V.len(V.sub(cam.at, cam.eye)) + 1.7, hw = Math.tan(cam.fov / 2) * D * 9 / 16 * .97, k = lerp(2.1, 1, e); o.sign = { key: W.hit, canvas: board(W.hit), p: V.add(V.add(cam.eye, V.mul(F, D)), V.mul(U, hw * .74)), x: V.mul(R, hw * k), y: V.mul(U, hw * .62 * k), c: [2.6, 1.9, 1.1], a: clamp(since * 30) }; }
    o.b = b; o.g = g; o.q = q; return o;
  }
  // a word as large as a 1024 x 512 picture allows, on one or two lines
  const made = {}; function board(w) { if (made[w]) return made[w]; const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d'), P = w.split(' '), two = P.length > 1 && w.length > 7; let L = [w]; if (two) { let bi = 1, bd = 99; for (let i = 1; i < P.length; i++) { const d = Math.abs(P.slice(0, i).join(' ').length - P.slice(i).join(' ').length); if (d < bd) { bd = d; bi = i; } } L = [P.slice(0, bi).join(' '), P.slice(bi).join(' ')]; } x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; const room = 480 / L.length; L.forEach((l, i) => { x.font = `400px ${font}`; const m = x.measureText(l), H = m.actualBoundingBoxAscent, s = Math.min(1000 / m.width, (room - 20) / H); x.font = `${400 * s}px ${font}`; x.fillText(l, 512, 16 + room * i + (room + H * s) / 2); }); return made[w] = c; }

  // ---------- the words on the picture ----------
  function text(c, t) {
    const x = c.getContext('2d'), w = c.width, h = c.height, u = w / 1080, b = t / BEAT; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); let used = false;
    const fit = (l, max, size) => { x.font = `${size}px ${font}`; const m = x.measureText(l).width; return Math.min(size, size * max / m); };
    const slam = (l, y, size, since, { col = '#fff', bg = null, rot = 0, until = 9, back = false } = {}) => { if (since < 0 || since > until) return; used = true; const e = back ? 1 : out(since / .11, 4), k = lerp(1.6, 1, e) * (1 + .05 * pulse(Math.abs(since - .11), .05)), s = fit(l, w * .88 / u, size) * u; x.save(); x.translate(w / 2, y * u); x.rotate(rot + (1 - e) * .05); x.scale(k, k); x.globalAlpha = clamp(since / .04 + (back ? 1 : 0)); x.font = `${s}px ${font}`; x.textAlign = 'center'; x.textBaseline = 'middle'; const m = x.measureText(l); if (bg) { const pw = m.width + s * .34, ph = s * 1.16; x.fillStyle = bg; x.fillRect(-pw / 2, -ph / 2, pw, ph); } else { x.shadowColor = 'rgba(0,0,0,.75)'; x.shadowBlur = s * .16; x.shadowOffsetY = s * .03; } x.fillStyle = col; x.fillText(l, 0, s * .06); x.restore(); };
    if (b < 4.0) { const L = W.hook, n = L.length; L.forEach((l, i) => { const last = i === n - 1; slam(l, 270 + i * 200, 205, t - [0, .5, 1.5][i] * BEAT * (n > 2 ? 1 : 1) + (i ? 0 : .2), { col: last ? '#14110d' : '#fff', bg: last ? '#63c79a' : null, rot: last ? -.03 : 0 }); }); }
    if (b >= 4 && b < 5) { used = true; x.fillStyle = '#fff'; x.save(); x.translate(w / 2, 360 * u); for (const k of [-1, 1]) { x.beginPath(); x.moveTo(-70 * u + k * 62 * u, 0); x.lineTo(50 * u + k * 62 * u, -72 * u); x.lineTo(50 * u + k * 62 * u, 72 * u); x.fill(); } x.restore(); }
    if (b >= 9.4 && b < 11.45) slam(W.turn, 300, 190, (b - 9.4) * BEAT, {});
    if (b >= 20 && b < 23) { slam(W.mode, 300, 190, (b - 20) * BEAT, { col: '#14110d', bg: '#63c79a', rot: -.03 }); W.rule.forEach((l, i) => slam(l.toUpperCase(), 490 + i * 116, 106, (b - 20.5 - i * .5) * BEAT, {})); }
    if (b >= 23) { used = true; const s = (b - 23) * BEAT, e = out(s / .35, 4); x.save(); x.fillStyle = `rgba(12,11,9,${.45 * e})`; x.fillRect(0, 0, w, h); x.translate(w / 2, 640 * u); mark(x, 330 * u, s); x.restore(); slam('HYPECHESS.PRO', 975, 170, s - BEAT * 1, {}); slam('PLAY A FRIEND WITH A LINK', 1120, 84, s - BEAT * 2, { col: '#14110d', bg: '#63c79a', rot: 0 }); slam('FREE. NO ACCOUNT.', 1240, 70, s - BEAT * 2.5, { col: '#e9dfcf' }); }
    return used;
  }
  // the logo builds itself: the legs of the H close in from above and below, the bullet flies through
  function mark(x, s, t) { const k = s / 800, e = out(t / .28, 4), o = (1 - e) * 500, f = (1 - out((t - .22) / .3, 3)) * -1900; x.save(); x.scale(k, k); x.translate(-420, -400); x.globalAlpha = clamp(t * 9); for (const a of [0, 400]) { x.fillStyle = '#f0d9b5'; x.beginPath(); x.moveTo(20 + a, 200 - o); x.lineTo(220 + a, -o); x.lineTo(220 + a, 301 - o); x.lineTo(20 + a, 301 - o); x.fill(); x.fillStyle = '#b58863'; x.beginPath(); x.moveTo(20 + a, 499 + o); x.lineTo(220 + a, 499 + o); x.lineTo(220 + a, 600 + o); x.lineTo(20 + a, 800 + o); x.fill(); } if (t > .22) { x.translate(f, 0); x.fillStyle = '#3f9a73'; x.fillRect(20, 300, 81, 200); x.fillStyle = '#63c79a'; x.beginPath(); x.moveTo(100, 300); x.lineTo(650, 300); x.quadraticCurveTo(770, 330, 820, 400); x.quadraticCurveTo(770, 470, 650, 500); x.lineTo(100, 500); x.fill(); } x.restore(); }
  return { scene, text, words: W, men, len: LEN, S, hits: S.acts.slice(0, K).map((a, i) => ({ i, took: a.took.length })), info: { isT, isQ, isK, isG, boom, king: !!(prey && prey.k === 'K') || isK } };
}
