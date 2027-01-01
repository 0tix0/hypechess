// hypechess — the site's settings: defaults and validation (AGPL-3.0-or-later)
// The owner changes them in the dashboard. Shared by the server, which enforces them, and the browser. What is not set is as written here.
export const DEFAULTS = {
  accounts: { signups: true, lichessLogin: false, minPassword: 6, reserved: [] },
  content: { scheduled: [] },
  clones: { off: [] }, // players who asked not to be cloned: "name" on chess.com, "li:name" on Lichess
  safety: { loginPerAccount: 5, loginPerIp: 20, signupsPerIp: 3, forgotPerIp: 5 },
};
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return v != null && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bool = (v, d) => (typeof v === 'boolean' ? v : d);

// a saved or edited configuration over the defaults, every value within a safe range
export function clean(c) {
  const D = DEFAULTS, { accounts: a = {}, content: t = {}, safety: s = {}, clones: l = {} } = c && typeof c === 'object' ? c : {}, list = x => (Array.isArray(x) ? x : []);
  return {
    accounts: { signups: bool(a.signups, D.accounts.signups), lichessLogin: bool(a.lichessLogin, D.accounts.lichessLogin), minPassword: int(a.minPassword, 4, 64, D.accounts.minPassword),
      reserved: list(a.reserved).map(x => str(x, 20).toLowerCase()).filter(x => /^[a-z0-9_-]{3,20}$/.test(x)).slice(0, 500) },
    content: { scheduled: list(t.scheduled).map(x => ({ text: str(x && x.text, 300), from: int(x && x.from, 0, 4e12, 0), to: int(x && x.to, 0, 4e12, 0) })).filter(x => x.text && x.to > x.from).slice(0, 50) },
    clones: { off: list(l && l.off).map(x => str(x, 40).toLowerCase()).filter(x => /^(li:)?[\w-]{2,30}$/.test(x)).slice(0, 500) },
    safety: { loginPerAccount: int(s.loginPerAccount, 3, 50, D.safety.loginPerAccount), loginPerIp: int(s.loginPerIp, 5, 500, D.safety.loginPerIp), signupsPerIp: int(s.signupsPerIp, 1, 100, D.safety.signupsPerIp), forgotPerIp: int(s.forgotPerIp, 1, 100, D.safety.forgotPerIp) },
  };
}
// what every visitor may see
export const publicView = c => ({ accounts: { signups: c.accounts.signups, lichessLogin: c.accounts.lichessLogin, minPassword: c.accounts.minPassword }, clones: c.clones });
export const activeScheduled = (c, t = Date.now()) => { const x = c.content.scheduled.find(x => t >= x.from && t < x.to); return x ? x.text : ''; };
