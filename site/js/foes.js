// Hypechess — who they are: seven opponents, one after the other, and what each of them can't help doing (AGPL-3.0-or-later)
// The faces are in cast.js. lv: how strong they are in each mode, 0 to 16 · how: how they play Traitor (varbot.js, varfoe.js) · rest: No turns: how long their pieces rest,
// compared with yours · habit: what you find out about them · voice: how high they talk, and with what kind of tone
export const FOES = {
  pawn: { name: 'The Pawn', line: 'New here. Says what it thinks.', lv: { traitor: 1, 'level-up': 1, 'no-turns': 1 }, how: { nerve: null, held: 120, want: day => (day < 2 ? [0, 1, 2, 3] : undefined) }, rest: 1.9, voice: { hz: 520, kind: 'triangle' },
    habit: { traitor: 'It can’t keep a secret: every evening it tells you what kind of piece it picked.', 'level-up': 'Its pawns can step sideways.', 'no-turns': 'Its pieces rest almost twice as long as yours.' } },
  rook: { name: 'The Rook', line: 'Straight ahead, and right now.', lv: { traitor: 3, 'level-up': 3, 'no-turns': 3 }, how: { held: -260, nerve: .3 }, rest: 1.55, voice: { hz: 118, kind: 'sawtooth', gain: .55 },
    habit: { traitor: 'It can’t wait: its traitor strikes the moment it is dark, whatever stands there.', 'level-up': 'Its rooks jump like knights.', 'no-turns': 'Its pieces rest half as long again as yours.' } },
  king: { name: 'The King', line: 'Trusts nobody. Not even his own.', lv: { traitor: 5, 'level-up': 5, 'no-turns': 5 }, how: { nerve: -9, trust: .4 }, rest: 1.35, voice: { hz: 190, kind: 'triangle' },
    habit: { traitor: 'He accuses somebody every night. Leave one of his pieces alone when you could take it, and he will suspect it.', 'level-up': 'He has two lives.', 'no-turns': 'His pieces rest a third longer than yours.' } },
  knight: { name: 'The Knight', line: 'Thinks around corners.', lv: { traitor: 7, 'level-up': 7, 'no-turns': 7 }, how: { mirror: true }, rest: 1.18, voice: { hz: 250, kind: 'square', gain: .4 },
    habit: { traitor: 'It copies you: it always picks the same kind of piece as you.', 'level-up': 'Its knights walk like a king, too.', 'no-turns': 'Its pieces rest a little longer than yours.' } },
  queen: { name: 'The Queen', line: 'Only the best is good enough.', lv: { traitor: 9, 'level-up': 9, 'no-turns': 8 }, how: { want: [3, 4], held: 420, nerve: .06 }, rest: 1.05, voice: { hz: 400, kind: 'sine', gain: 1.3 },
    habit: { traitor: 'Her traitor only moves for a rook or a queen. Nothing less.', 'level-up': 'She jumps like a knight, too.', 'no-turns': 'Her pieces are nearly as quick as yours.' } },
  bishop: { name: 'The Bishop', line: 'Never lies. Says so himself.', lv: { traitor: 11, 'level-up': 11, 'no-turns': 9 }, how: { nerve: .04 }, rest: .95, voice: { hz: 160, kind: 'sine', gain: 1.5 },
    habit: { traitor: 'Every evening he tells you what kind of piece he picked. It is never true.', 'level-up': 'His bishops can step straight ahead.', 'no-turns': 'His pieces rest a little less than yours.' } },
  traitor: { name: 'The Traitor', line: 'Whose side is it on?', lv: { traitor: 14, 'level-up': 14, 'no-turns': 11 }, how: { nerve: .03, held: 320 }, rest: .85, voice: { hz: 92, kind: 'sine', gain: 1.7 },
    habit: { traitor: 'No habits. It sees what you leave alone, and it waits.', 'level-up': 'Every piece of it has a talent already.', 'no-turns': 'Its pieces are quicker than yours.' } },
};
export const ORDER = Object.keys(FOES);
// one more, at the end of the row, once you have met the Pawn. It says it is the Pawn. grow: it plays better with every night
FOES.other = { name: 'The Pawn', line: 'New here. Says what it thinks.', lv: { traitor: 1, 'level-up': 2, 'no-turns': 2 }, grow: 3.5, how: { nerve: .05, held: 200 }, rest: 1.9, voice: { hz: 210, kind: 'triangle', gain: 1.1 },
  habit: { traitor: 'It plays a little better every night. Do not let it get late.', 'level-up': 'It plays better the longer you stay.', 'no-turns': 'Its pieces wake up faster the longer you stay.' } };
export const everyone = S => (open(S, 'other') ? [...ORDER, 'other'] : ORDER);
// three things to do against each of them. f: what the game says about itself (facts), win: you won, s: seconds
export const GOALS = {
  traitor: [['Beat THEM', f => f.win], ['Catch THEIR traitor', f => f.caught], ['Take a rook or the queen with yours', f => f.big]],
  'level-up': [['Beat THEM', f => f.win], ['Raise a piece to level 4', f => f.top >= 4], ['Win and keep your queen', f => f.win && f.queen]],
  'no-turns': [['Beat THEM', f => f.win], ['Win within a minute', f => f.win && f.s <= 60], ['Win and keep your queen', f => f.win && f.queen]],
};
const HE = { king: ['him', 'his'], bishop: ['him', 'his'], queen: ['her', 'her'] };
export const goalText = (t, who) => { const [a, b] = HE[who] || ['it', 'its']; return t.replace('THEM', a).replace('THEIR', b); };

// ---------- how far you are. S: the store of one mode: { foes: { pawn: { w, l, run, m: [1, 0, 1] } } } ----------
export const at = (S, who) => (S && S.foes && S.foes[who]) || { w: 0, l: 0, run: 0, m: [0, 0, 0] };
// somebody is there for you once you have beaten the one before, or lost to them three times
export const open = (S, who) => { if (who === 'other') return at(S, 'pawn').w > 0 || at(S, 'pawn').l >= 3 || at(S, 'other').w + at(S, 'other').l > 0; const i = ORDER.indexOf(who); return i <= 0 || at(S, who).w + at(S, who).l > 0 || at(S, ORDER[i - 1]).w > 0 || at(S, ORDER[i - 1]).l >= 3; };
export const next = S => ORDER.find(k => open(S, k) && !at(S, k).w) || ORDER.find(k => at(S, k).m.some(x => !x)) || 'traitor';
// you know what they do once you have beaten them, or lost twice
export const known = (S, who) => at(S, who).w > 0 || at(S, who).l >= 2;
// a little easier after every game you lose to them in a row, a little stronger after every one you win
export const strength = (S, who, mode) => Math.max(0, Math.min(16, FOES[who].lv[mode] + Math.max(-3, Math.min(3, at(S, who).run || 0))));
export function record(S, who, mode, f, res) { const F = S.foes ||= {}, x = F[who] = { ...at(S, who), m: [...at(S, who).m] }, got = []; if (res === 'win') { x.w++; x.run = Math.max(1, (x.run || 0) + 1); } else if (res === 'loss') { x.l++; x.run = Math.min(-1, (x.run || 0) - 1); } GOALS[mode].forEach(([, ok], i) => { if (!x.m[i] && ok({ ...f, win: res === 'win' })) { x.m[i] = 1; got.push(i); } }); x.at = Date.now(); return got; }
// two devices, one player: the better of both
export const join = (a = {}, b = {}) => { const o = {}; for (const k of [...ORDER, 'other']) { const x = a[k], y = b[k]; if (!x && !y) continue; if (!x || !y) { o[k] = x || y; continue; } const z = (x.at || 0) > (y.at || 0) ? x : y; o[k] = { ...z, w: Math.max(x.w || 0, y.w || 0), l: Math.max(x.l || 0, y.l || 0), m: [0, 1, 2].map(i => ((x.m && x.m[i]) || (y.m && y.m[i]) ? 1 : 0)) }; } return o; };
