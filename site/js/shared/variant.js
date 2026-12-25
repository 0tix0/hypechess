// Hypechess — the rules of the modes with turns, all in one place (AGPL-3.0-or-later)
// The same code runs in the browser, in the computer player and on the server, so a game can never follow different rules in two places.
// Every mode is chess with one thing changed, and in all of them you win by taking the king: there is no check and no mate, and whoever has no
// move left has lost.
//
// A piece is one number: what it can do (the low bits), whose it is, what it looks like. That is why a rook can learn the knight's jump:
// one more bit is set. Squares are 0 (a1) to 63 (h8); an empty square is 0.
export const P = 1, N = 2, B = 4, R = 8, K = 16, W = 32, F = 64, C = 128, D = 256, PD = 512, PS = 1024, PW = 2048, J = 4096, MOVES = 8191;
export const ROYAL = 1 << 13, BLACK = 1 << 14, LOOK = 15, FRESH = 1 << 18; // FRESH: has not moved yet
export const KINDS = 'pnbrqk', look = c => (c >> LOOK) & 7, side = c => (c & BLACK ? 1 : 0);
const CAN = [P, N, B, R, B | R, K], make1 = (k, s, fresh = 0) => CAN[k] | (k === 5 ? ROYAL : 0) | (s ? BLACK : 0) | (k << LOOK) | (fresh ? FRESH : 0);
export const man = (ch, s, fresh = 0) => make1(KINDS.indexOf(ch), s, fresh);
export const sq = s => (s.charCodeAt(1) - 49) * 8 + s.charCodeAt(0) - 97, at = i => 'abcdefgh'[i & 7] + ((i >> 3) + 1);

// ---------- where a piece reaches on an empty board ----------
const HOPS = { [N]: [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]], [K]: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], [W]: [[1, 0], [-1, 0], [0, 1], [0, -1]], [F]: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  [C]: [[1, 3], [3, 1], [-1, 3], [-3, 1], [1, -3], [3, -1], [-1, -3], [-3, -1]], [D]: [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [2, -2], [-2, 2], [-2, -2]] };
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8, each = f => Array.from({ length: 64 }, (_, i) => f(i & 7, i >> 3));
export const HOP = Object.fromEntries(Object.entries(HOPS).map(([k, L]) => [k, each((x, y) => Uint8Array.from(L.filter(([a, b]) => on(x + a, y + b)).map(([a, b]) => (y + b) * 8 + x + a)))]));
export const RAY = DIRS.map(([a, b]) => each((x, y) => { const L = []; for (let i = 1; on(x + a * i, y + b * i); i++) L.push((y + b * i) * 8 + x + a * i); return Uint8Array.from(L); }));
const HOPPERS = [N, K, W, F, C, D];

// ---------- the modes ----------
// The modes with a secret: before the game each side points at one piece, and only they know which one it is.
// theirs: it is one of the other side's pieces · kinds: what it can be
export const SECRET = { 'traitor': { theirs: true, kinds: [1, 2] }, 'undercover-queen': { kinds: [0] }, 'secret-king': { kinds: [1, 2, 3] }, 'ghost': { kinds: [1] }, 'bomb': { kinds: [0, 1, 2, 3, 4] } };
export const WAKE = 10; // Traitor: how many half-moves they sleep
// move: from | to << 6 | what << 12
export const PROMO = 1, SHORT = 2, LONG = 3, TWO = 4, EP = 5, OPEN = 6, BLIND = 7; // OPEN: the pawn shows it is a queen. BLIND: a ghost moved, and all you see is where it was
const START = 'rnbqkbnr';
export function begin(mode, opt = {}) {
  const b = new Array(64).fill(0); for (let x = 0; x < 8; x++) { b[x] = man(START[x], 0, 1); b[56 + x] = man(START[x], 1, 1); b[8 + x] = man('p', 0, 1); b[48 + x] = man('p', 1, 1); }
  return { m: mode, b, t: 0, n: 0, ep: -1, spy: [-1, -1], un: [-1, -1], life: [0, 0], g: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], poison: [0, 0], early: [0, 0], still: 0, ...opt.more };
}
// the secret is chosen: side t's is the piece on i
export function hide(p, t, i) { p.spy[t] = i; if (p.ghost) p.un[t] = i; if (p.crown) p.b[i] |= ROYAL; }

export class Pos {
  constructor(g) {
    this.m = g.m; this.b = Int32Array.from(g.b); this.t = g.t; this.n = g.n; this.ep = g.ep ?? -1; this.g = (g.g || [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]]).map(a => [...a]);
    this.spy = [...(g.spy || [-1, -1])]; // where the secret of each side stands, -1: used, gone, or not yours to know
    this.un = [...(g.un || [-1, -1])]; // Ghost: where it was last seen, + 64 when it has jumped away from there
    this.life = [...(g.life || [0, 0])]; this.poison = [...(g.poison || [0, 0])]; this.early = [...(g.early || [0, 0])]; this.still = g.still || 0; this.win = -1; // -1: nobody yet, 0 / 1: that side, 2: nobody any more (a draw)
    this.kings = [-1, -1]; for (let i = 0; i < 64; i++) if (this.b[i] > 0 && this.b[i] & ROYAL && look(this.b[i]) === 5) this.kings[side(this.b[i])] = i; // the king everybody sees
    const m = g.m; this.learn = m === 'level-up'; this.traitor = m === 'traitor'; this.queen = m === 'undercover-queen'; this.crown = m === 'secret-king'; this.ghost = m === 'ghost'; this.bomb = m === 'bomb'; this.log = []; this.back = [];
  }
  save() { return { m: this.m, b: [...this.b], t: this.t, n: this.n, ep: this.ep, spy: [...this.spy], un: [...this.un], g: this.g.map(a => [...a]), life: [...this.life], poison: [...this.poison], early: [...this.early], still: this.still }; }
  can(c) { return (c & MOVES) | this.g[side(c)][look(c)]; }

  // ---------- moves ----------
  // all moves of the side whose turn it is, into `out` (numbers). takes: only captures
  gen(out = [], takes = false) {
    const t = this.t, b = this.b, spy = this.traitor && this.n >= WAKE ? this.spy[t] : -1; for (let i = 0; i < 64; i++) { const c = b[i]; if (c > 0 && (side(c) === t || i === spy)) this.from(i, c, t, out, takes); }
    if (this.queen && this.spy[t] >= 0) this.slip(this.spy[t], t, out, takes); return out;
  }
  from(i, c, t, out, takes) {
    const b = this.b, w = side(c) !== t ? c & MOVES : this.can(c), foe = x => x > 0 && side(x) !== t, pawn = look(c) === 0, end = (t ? 0 : 7) + (this.early[t] ? (t ? 1 : -1) : 0);
    const last = to => (pawn && (t ? (to >> 3) <= end : (to >> 3) >= end) ? PROMO : 0), add = (to, what = 0) => out.push(i | to << 6 | what << 12), go = to => { const x = b[to]; if (x === 0 ? !takes : foe(x)) add(to, last(to)); return x === 0; };
    if (w & P) { const up = t ? -8 : 8, y = i >> 3, x = i & 7, a = i + up;
      if (a >= 0 && a < 64) {
        if (b[a] === 0) { const q = last(a); if (!takes || q) add(a, q); const z = a + up; if (!takes && pawn && z >= 0 && z < 64 && b[z] === 0 && ((y === (t ? 6 : 1) && c & FRESH) || w & PD) && !q) add(z, last(z) || TWO); }
        else if (w & PS && foe(b[a])) add(a, last(a));
        if (x > 0) { const z = a - 1; if (foe(b[z])) add(z, last(z)); else if (z === this.ep && b[z] === 0 && pawn) add(z, EP); } if (x < 7) { const z = a + 1; if (foe(b[z])) add(z, last(z)); else if (z === this.ep && b[z] === 0 && pawn) add(z, EP); }
      }
      if (w & PW && !takes) { if (x > 0 && b[i - 1] === 0) add(i - 1); if (x < 7 && b[i + 1] === 0) add(i + 1); }
    }
    for (const k of HOPPERS) if (w & k) { const L = HOP[k][i]; for (let j = 0; j < L.length; j++) go(L[j]); }
    if (w & (B | R)) { const a = w & R ? 0 : 4, z = w & B ? 8 : 4, over = w & J; for (let d = a; d < z; d++) { const L = RAY[d][i]; let jumped = false; for (let j = 0; j < L.length; j++) { if (go(L[j])) continue; const x = b[L[j]]; if (over && !jumped && x > 0 && side(x) === t) { jumped = true; continue; } break; } } }
    if (look(c) === 5 && c & FRESH && !takes && side(c) === t && (i === 4 || i === 60)) { const o = i - 4, r = x => b[o + x] > 0 && look(b[o + x]) === 3 && b[o + x] & FRESH && side(b[o + x]) === t; if (r(7) && !b[o + 5] && !b[o + 6]) add(o + 6, SHORT); if (r(0) && !b[o + 1] && !b[o + 2] && !b[o + 3]) add(o + 2, LONG); }
  }
  // Undercover queen: every queen move of the pawn on i that no pawn could make
  slip(i, t, out, takes) {
    const b = this.b, up = t ? -8 : 8; for (let d = 0; d < 8; d++) { const L = RAY[d][i]; for (let j = 0; j < L.length; j++) { const z = L[j], x = b[z], foe = x > 0 && side(x) !== t; if (x > 0 && !foe) break;
      const pawn = j === 0 ? (z === i + up ? x === 0 : (z === i + up - 1 || z === i + up + 1) && (foe || z === this.ep)) : j === 1 && z === i + 2 * up && x === 0 && b[i] & FRESH; if (!pawn && (foe || !takes)) out.push(i | z << 6 | OPEN << 12); if (x !== 0) break; } }
  }

  // ---------- playing a move, and taking it back ----------
  put(i, c) { this.log.push(i, this.b[i]); this.b[i] = c; }
  make(m) {
    const t = this.t, o = 1 - t, b = this.b, spy = this.spy, un = this.un, from = m & 63, to = m >> 6 & 63, what = m >> 12; this.back.push([this.log.length, this.ep, spy[0], spy[1], un[0], un[1], this.kings[0], this.kings[1], this.life[0], this.life[1], this.poison[0], this.poison[1], this.still, this.win, m]);
    this.ep = -1; this.still++; if (what === BLIND) { un[t] = from | 64; this.t = o; this.n++; return this; }
    const gone = what === EP ? to + (t ? 8 : -8) : to, taken = b[gone], boom = this.bomb && taken > 0 && spy[o] === gone; let c = b[from] & ~FRESH;
    if (taken > 0) { this.still = 0; for (const s of [0, 1]) if (spy[s] === gone) { spy[s] = -1; un[s] = -1; } if (this.learn) c |= taken & (MOVES & ~P); }
    const secret = spy[t] === from; if (this.traitor) { if (secret && side(c) !== t) { c ^= BLACK; spy[t] = -1; } else if (spy[o] === from) spy[o] = to; } // the traitor shows whose it is; until then it only pretends
    else if (secret) { spy[t] = to; if (this.ghost) { if (taken > 0) spy[t] = un[t] = -1; else un[t] = from | 64; } }
    if (look(c) === 0) this.still = 0; if (what === PROMO || what === OPEN) { c = (c & ~(7 << LOOK) & ~P) | B | R | 4 << LOOK; if (this.queen && secret) spy[t] = -1; }
    if (what === EP) this.put(gone, 0); this.put(from, 0); this.put(to, c); if (c & ROYAL && look(c) === 5) this.kings[t] = to;
    if (what === TWO) this.ep = from + (t ? -8 : 8); else if (what === SHORT || what === LONG) { const y = t ? 56 : 0, r = y + (what === SHORT ? 7 : 0), z = y + (what === SHORT ? 5 : 3), q = b[r] & ~FRESH; this.put(r, 0); this.put(z, q); for (const s of [0, 1]) if (spy[s] === r) spy[s] = z; }
    if (taken > 0) {
      if (taken & ROYAL) { if (this.life[o]) { this.life[o]--; this.home(o, taken); } else { if (look(taken) === 5) this.kings[o] = -1; this.win = t; } }
      if (boom || (this.poison[o] && look(taken) === 0)) { if (!boom) this.poison[o]--; this.put(to, 0); if (spy[t] === to) spy[t] = -1; if (c & ROYAL) { if (this.life[t]) { this.life[t]--; this.home(t, c); } else { this.kings[t] = -1; this.win = this.win < 0 ? o : 2; } } }
    }
    this.t = o; this.n++; return this;
  }
  unmake() {
    const u = this.back.pop(), L = this.log; while (L.length > u[0]) { const c = L.pop(), i = L.pop(); this.b[i] = c; }
    this.ep = u[1]; this.spy[0] = u[2]; this.spy[1] = u[3]; this.un[0] = u[4]; this.un[1] = u[5]; this.kings[0] = u[6]; this.kings[1] = u[7]; this.life[0] = u[8]; this.life[1] = u[9]; this.poison[0] = u[10]; this.poison[1] = u[11]; this.still = u[12]; this.win = u[13]; this.t = 1 - this.t; this.n--; return u[14];
  }
  // Ghost: whoever cannot see it may walk into it, and takes it there. → the move as it really goes
  bump(m) {
    const z = this.ghost ? this.spy[1 - this.t] : -1, from = m & 63, to = m >> 6 & 63, what = m >> 12; if (z < 0 || what === BLIND) return m; if (to === z) return what === PROMO ? m : from | z << 6;
    const dx = (to & 7) - (from & 7), dy = (to >> 3) - (from >> 3), n = Math.max(Math.abs(dx), Math.abs(dy)); if (n < 2 || (dx && dy && Math.abs(dx) !== Math.abs(dy))) return m; // a knight jumps over it
    for (let k = 1; k < n; k++) if (from + (dy / n * 8 + dx / n) * k === z) return from | z << 6; return m;
  }
  // Ghost: is the king of side t in its reach? He feels it, that much is fair
  felt(t) { const z = this.ghost ? this.spy[1 - t] : -1, k = this.kings[t]; return z >= 0 && k >= 0 && HOP[N][z].includes(k); }
  // a king with a second life comes back at home, on the free square nearest to where he began
  home(s, c) { const y = s ? 7 : 0, L = Array.from({ length: 64 }, (_, i) => i).filter(i => this.b[i] === 0).sort((a, b) => Math.max(Math.abs((a & 7) - 4), Math.abs((a >> 3) - y)) - Math.max(Math.abs((b & 7) - 4), Math.abs((b >> 3) - y)) || a - b); this.put(L[0], c & ~FRESH); this.kings[s] = L[0]; }
  // is square i attacked by side s?
  attacked(i, s) {
    const b = this.b, x = i & 7, dn = s ? 8 : -8, a = i + dn; const q = z => { const c = b[z]; return c > 0 && side(c) === s ? this.can(c) : 0; };
    if (a >= 0 && a < 64) { if (x > 0 && q(a - 1) & P) return true; if (x < 7 && q(a + 1) & P) return true; if (q(a) & PS) return true; }
    for (const k of HOPPERS) for (const z of HOP[k][i]) if (q(z) & k) return true;
    for (let d = 0; d < 8; d++) { let over = false; for (const z of RAY[d][i]) { const c = b[z]; if (c === 0) continue; if (side(c) !== s) break; const w = this.can(c), can = w & (d < 4 ? R : B); if (can && (!over || w & J)) return true; if (over) break; over = true; } } return false;
  }
}

// ---------- Powers: the same three cards for both sides, and each takes one ----------
// g: [piece, what it can do from now on] · do: something that happens once, on the board · s: seconds on the clock
const free = (p, t, rows) => { const L = []; for (const r of rows) for (let x = 0; x < 8; x++) { const i = (t ? 7 - r : r) * 8 + x; if (p.b[i] === 0) L.push(i); } return L; }, mine = (p, t, k) => { const L = []; for (let i = 0; i < 64; i++) if (p.b[i] > 0 && side(p.b[i]) === t && look(p.b[i]) === k) L.push(i); return L; }, any = (L, rnd) => L[Math.floor(rnd() * L.length)];
// pawns that have left home: one that changes sides at home would be a queen a moment later
const strays = (p, t) => mine(p, t, 0).filter(i => i >> 3 !== (t ? 6 : 1));
const become = (p, i, ch) => p.put(i, man(ch, side(p.b[i])));
export const CARDS = {
  'long-pawns': { name: 'Long pawns', text: 'Your pawns can always move two squares.', g: [0, PD] },
  'straight-pawns': { name: 'Straight pawns', text: 'Your pawns can also take straight ahead.', g: [0, PS] },
  'side-pawns': { name: 'Sidestep', text: 'Your pawns can also step sideways.', g: [0, PW] },
  'early-queens': { name: 'Early queens', text: 'Your pawns become queens one row earlier.', k: 0, do: (p, t) => { p.early[t] = 1; }, no: (p, t) => p.early[t] },
  'poison': { name: 'Poisoned pawns', text: 'The next two pieces that take a pawn of yours die with it.', k: 0, do: (p, t) => { p.poison[t] += 2; } },
  'two-pawns': { name: 'Two more pawns', text: 'Two new pawns land on your third row.', do: (p, t, rnd) => { for (let n = 0; n < 2; n++) { const L = free(p, t, [2]); if (L.length) p.put(any(L, rnd), man('p', t)); } }, no: (p, t) => free(p, t, [2]).length < 2 },
  'walking-knights': { name: 'Walking knights', text: 'Your knights can also step one square, like a king.', g: [1, K] },
  'long-knights': { name: 'Long jump', text: 'Your knights can also jump three squares and one to the side.', g: [1, C] },
  'new-knight': { name: 'One more knight', text: 'A new knight lands on your side of the board.', do: (p, t, rnd) => { const L = free(p, t, [0, 1, 2]); if (L.length) p.put(any(L, rnd), man('n', t)); }, no: (p, t) => !free(p, t, [0, 1, 2]).length },
  'walking-bishops': { name: 'Walking bishops', text: 'Your bishops can also step one square straight.', g: [2, W] },
  'ghost-bishops': { name: 'Ghost bishops', text: 'Your bishops can pass through one of your own pieces.', g: [2, J] },
  'jumping-bishops': { name: 'Jumping bishops', text: 'Your bishops can also jump like knights.', g: [2, N] },
  'walking-rooks': { name: 'Walking rooks', text: 'Your rooks can also step one square diagonally.', g: [3, F] },
  'ghost-rooks': { name: 'Ghost rooks', text: 'Your rooks can pass through one of your own pieces.', g: [3, J] },
  'jumping-rooks': { name: 'Jumping rooks', text: 'Your rooks can also jump like knights.', g: [3, N] },
  'jumping-queen': { name: 'Jumping queen', text: 'Your queen can also jump like a knight.', g: [4, N] },
  'jumping-king': { name: 'Jumping king', text: 'Your king can also jump like a knight.', g: [5, N] },
  'second-life': { name: 'Second life', text: 'When your king is taken, he comes back. Once.', do: (p, t) => { p.life[t]++; }, no: (p, t) => p.life[t] },
  'deserter': { name: 'Deserter', text: 'One of their pawns joins you.', do: (p, t, rnd) => { const L = strays(p, 1 - t); if (L.length) { const i = any(L, rnd); p.put(i, (p.b[i] ^ BLACK) & ~FRESH); } }, no: (p, t) => !strays(p, 1 - t).length },
  'knighted': { name: 'Knighted', text: 'Your pawn furthest forward becomes a knight.', k: 0, do: (p, t) => { const L = mine(p, t, 0); if (L.length) become(p, t ? Math.min(...L) : Math.max(...L), 'n'); } },
  'trade-up': { name: 'Trade up', text: 'One of your bishops becomes a rook.', k: 2, do: (p, t, rnd) => { const L = mine(p, t, 2); if (L.length) become(p, any(L, rnd), 'r'); } },
  'more-time': { name: 'More time', text: 'Fifteen seconds more on your clock.', s: 15 },
};
export const PICKS = [0, 12, 24, 36, 48]; // a choice before the first move, then after every six moves
export const ready = (p, t, id) => { const c = CARDS[id], k = c.g ? c.g[0] : c.k; if (k != null && !mine(p, t, k).length) return false; if (c.g && p.g[t][k] & c.g[1]) return false; return !(c.no && c.no(p, t)); };
export function deal(p, rnd, clock = true) { // three different ones that are of use to both sides, not all about the same piece
  // nobody wins by luck of the cards: a power that lets the side to move take the king at once is left out
  const wins = id => { for (let i = 0; i < 2; i++) { const q = new Pos(p.save()), t = p.t; take(q, t, id, rnd); q.t = t; const k = q.kings[1 - t]; if (k >= 0 && q.gen([], true).some(m => (m >> 6 & 63) === k)) return true; } return false; }, now = p.gen([], true).some(m => (m >> 6 & 63) === p.kings[1 - p.t]);
  const L = Object.keys(CARDS).filter(id => (clock || !CARDS[id].s) && ready(p, 0, id) && ready(p, 1, id) && (now || !wins(id))), out = [], kinds = {}; while (out.length < 3 && L.length) { const id = L.splice(Math.floor(rnd() * L.length), 1)[0], c = CARDS[id], k = c.g ? c.g[0] : c.k ?? 9; if ((kinds[k] || 0) >= (k === 9 ? 2 : 1) && L.length > 3) continue; kinds[k] = (kinds[k] || 0) + 1; out.push(id); } return out;
}
// → the squares that changed at once, for the page to show
export function take(p, t, id, rnd) { const c = CARDS[id], was = Int32Array.from(p.b); if (c.g) p.g[t][c.g[0]] |= c.g[1]; if (c.do) c.do(p, t, rnd); p.log.length = 0; p.back.length = 0; for (const s of [0, 1]) { p.kings[s] = -1; for (let i = 0; i < 64; i++) if (p.b[i] > 0 && p.b[i] & ROYAL && side(p.b[i]) === s) p.kings[s] = i; } const L = []; for (let i = 0; i < 64; i++) if (was[i] !== p.b[i]) L.push(i); return L; }
// a position from its usual notation, for examples and tests: pieces on their home squares have not moved yet
export function from(text, mode, more = {}) {
  const g = begin(mode), [rows, t = 'w'] = text.split(' '); g.b.fill(0); rows.split('/').forEach((r, k) => { let x = 0; for (const c of r) { if (c > '0' && c < '9') { x += +c; continue; } const i = (7 - k) * 8 + x++, s = c === c.toLowerCase() ? 1 : 0, l = c.toLowerCase(), y = i >> 3, home = l === 'p' ? y === (s ? 6 : 1) : y === (s ? 7 : 0) && START[i & 7] === l; g.b[i] = man(l, s, home); } }); g.t = t === 'b' ? 1 : 0; return new Pos({ ...g, ...more });
}
// a position that knows less than the referee, and hears of a move: m.spy: it was a traitor · m.show: a ghost steps out of nowhere · m.bump: the mover ran into one
export function follow(p, m) {
  const t = p.t, a = m.m & 63, z = m.m >> 6 & 63; if (m.spy) p.spy[t] = a; if (m.show && !(p.b[a] > 0)) { p.b[a] = man('n', t); p.un[t] = -1; } if (p.ghost && (m.bump || m.hit) && !(p.b[z] > 0)) { p.b[z] = man('n', 1 - t); p.un[1 - t] = -1; } if (m.king && p.b[z] > 0) p.b[z] |= ROYAL; if (m.hit && p.bomb && p.spy[1 - t] < 0) p.spy[1 - t] = m.m >> 12 === EP ? z + (t ? 8 : -8) : z; return p;
}
export const find = (p, u) => { const a = sq(u.slice(0, 2)), b = sq(u.slice(2, 4)); return p.gen().find(m => (m & 63) === a && (m >> 6 & 63) === b); };
