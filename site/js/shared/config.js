// hypechess — site settings: defaults and validation (AGPL-3.0-or-later)
// The owner edits these live from Admin → Site control. Shared by the server (which enforces them)
// and the browser (which shows them). Anything not set falls back to these defaults.
// every time control: id → base seconds, increment, label. Ids are the base seconds, plus the increment
// for increment controls (3+2 → 182), so old games (15, 30, 60, 120) keep their ids.
export const TCS = {
  15: { base: 15, inc: 0, label: '15s', kind: 'Hyperbullet', pool: 'hyper' },
  30: { base: 30, inc: 0, label: '30s', kind: 'Hyperbullet', pool: 'hyper' },
  60: { base: 60, inc: 0, label: '1+0', kind: 'Bullet', pool: 'bullet' },
  120: { base: 120, inc: 0, label: '2+0', kind: 'Bullet', pool: 'bullet' },
  121: { base: 120, inc: 1, label: '2+1', kind: 'Bullet', pool: 'bullet' },
  180: { base: 180, inc: 0, label: '3+0', kind: 'Blitz', pool: 'blitz' },
  182: { base: 180, inc: 2, label: '3+2', kind: 'Blitz', pool: 'blitz' },
  300: { base: 300, inc: 0, label: '5+0', kind: 'Blitz', pool: 'blitz' },
  600: { base: 600, inc: 0, label: '10+0', kind: 'Rapid', pool: 'rapid' },
  910: { base: 900, inc: 10, label: '15+10', kind: 'Rapid', pool: 'rapid' },
};
// a premove costs exactly this much of the clock (chess.com's rule); no other move can cost less
export const PREMOVE_MS = 100, PREMOVE_S = PREMOVE_MS / 1000;
// time controls offered when you challenge a person (3×3 grid: bullet, blitz, rapid)
export const PVP_TCS = ['15', '30', '60', '180', '300', '600'];
// offered for games against bots (the rest stay above so old games still show their name)
export const OFFERED = ['15', '30', '60', '180'];
export const tcOf = id => TCS[id] || { base: +id || 60, inc: 0, label: (+id || 60) + 's', kind: '', pool: 'bullet' };
// The board and pieces new visitors get. When these change for everyone, raise LOOK_V: a look saved in Admin before that is
// then ignored. (Admin saves every setting at once, so the old brown board kept coming back a moment after each page opened.)
export const LOOK_V = 3;
export const DEFAULTS = {
  play: {
    timeControls: { 15: true, 30: true, 60: true, 120: true, 121: true, 180: true, 182: true, 300: true, 600: true, 910: true },
    bots: [[800, 'Beginner'], [1200, 'Casual'], [1600, 'Club'], [2000, 'Expert'], [2500, 'Master']].map(([r, name]) => ({ r, name })),
    rated: false, // ratings are paused (see site/js/features.js)
  },
  accounts: { signups: true, lichessLogin: false, minPassword: 6, startRating: 1500, reserved: [] },
  ratings: { farmHalfAfter: 3, farmZeroAfter: 7, lbMinGames: 30, lbMaxRd: 80, lbActiveDays: 7, ratedRange: 400 },
  look: { v: LOOK_V, board: 'brown', piece: 'cburnett', siteName: 'Hypechess', tagline: '', footer: '' },
  content: { scheduled: [], dailyClone: '', about: '' },
  safety: { loginPerAccount: 5, loginPerIp: 20, signupsPerIp: 3, forgotPerIp: 5, flagTimingCv: 0.25, flagUpsetGap: 500, flagVelocity: 300 },
};

const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const str = (v, max, d) => (typeof v === 'string' ? v.trim().slice(0, max) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const ID = /^[a-z0-9-]{1,30}$/;

// merge a stored/edited config over the defaults, clamping every value to a safe range
export function clean(c = {}) {
  const D = DEFAULTS, p = c.play || {}, a = c.accounts || {}, r = c.ratings || {}, l = c.look || {}, t = c.content || {}, s = c.safety || {};
  const tcs = {}; for (const k of Object.keys(TCS)) tcs[k] = OFFERED.includes(k) && bool(p.timeControls && p.timeControls[k], D.play.timeControls[k]);
  if (!Object.values(tcs).some(Boolean)) tcs[30] = true; // never switch every time control off
  let bots = Array.isArray(p.bots) ? p.bots.map(b => ({ r: int(b && b.r, 100, 3200, null), name: str(b && b.name, 30, '') })).filter(b => b.r) : D.play.bots;
  bots = bots.map(b => ({ r: b.r, name: b.name || 'Bot ' + b.r })).filter((b, i, A) => A.findIndex(x => x.r === b.r) === i).sort((x, y) => x.r - y.r).slice(0, 30);
  if (!bots.length) bots = D.play.bots;
  const reserved = (Array.isArray(a.reserved) ? a.reserved : []).map(x => str(x, 20, '').toLowerCase()).filter(x => /^[a-z0-9_-]{3,20}$/.test(x)).slice(0, 500);
  const scheduled = (Array.isArray(t.scheduled) ? t.scheduled : []).map(x => ({ text: str(x && x.text, 300, ''), from: int(x && x.from, 0, 4e12, 0), to: int(x && x.to, 0, 4e12, 0) })).filter(x => x.text && x.to > x.from).slice(0, 50);
  return {
    play: { timeControls: tcs, bots, rated: bool(p.rated, D.play.rated) },
    accounts: { signups: bool(a.signups, D.accounts.signups), lichessLogin: bool(a.lichessLogin, D.accounts.lichessLogin), minPassword: int(a.minPassword, 4, 64, 6), startRating: int(a.startRating, 400, 2500, 1500), reserved },
    ratings: { farmHalfAfter: int(r.farmHalfAfter, 1, 100, 3), farmZeroAfter: int(r.farmZeroAfter, 1, 200, 7), lbMinGames: int(r.lbMinGames, 0, 1000, 30), lbMaxRd: int(r.lbMaxRd, 45, 350, 80), lbActiveDays: int(r.lbActiveDays, 1, 365, 7), ratedRange: int(r.ratedRange, 100, 3000, 400) },
    look: { v: LOOK_V, board: l.v >= LOOK_V && ID.test(l.board || '') ? l.board : D.look.board, piece: l.v >= LOOK_V && ID.test(l.piece || '') ? l.piece : D.look.piece, siteName: str(l.siteName, 30, D.look.siteName) || D.look.siteName, tagline: str(l.tagline, 120, D.look.tagline), footer: str(l.footer, 200, '') },
    content: { scheduled, dailyClone: /^[A-Za-z0-9_-]{0,30}$/.test(t.dailyClone || '') ? (t.dailyClone || '') : '', about: str(t.about, 5000, '') },
    safety: { loginPerAccount: int(s.loginPerAccount, 3, 50, 5), loginPerIp: int(s.loginPerIp, 5, 500, 20), signupsPerIp: int(s.signupsPerIp, 1, 100, 3), forgotPerIp: int(s.forgotPerIp, 1, 100, 5),
      flagTimingCv: num(s.flagTimingCv, 0.05, 0.9, 0.25), flagUpsetGap: int(s.flagUpsetGap, 100, 2000, 500), flagVelocity: int(s.flagVelocity, 100, 2000, 300) },
  };
}
// the part anyone may see (no safety thresholds)
export function publicView(c) { const { safety, ...rest } = c; return rest; }
// the announcement showing right now, if any
export function activeScheduled(c, t = Date.now()) { const a = (c.content.scheduled || []).find(x => x.from <= t && t < x.to); return a ? a.text : ''; }
