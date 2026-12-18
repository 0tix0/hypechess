import { play } from '../sound.js';
// hypechess — your playbook: the rules, with your own numbers beside them (AGPL-3.0-or-later)
import { h, fx, fint, kv, toast, prefs } from '../util.js';
import { S, key, setUser, loadUser } from '../data.js';
import { basicStats, engineStats, analysedCount } from '../ctx.js';
import { bus } from '../util.js';

export async function render(root) {
  const B = basicStats(); const E = analysedCount() >= 30 ? await engineStats() : null;
  const n = (v, d = 1, suf = '') => h('b', null, v == null ? '—' : fx(v, d) + suf);
  const rule = (title, why, ...steps) => h('section', { class: 'box rule' }, h('h2', null, title), why ? h('p', { class: 'why' }, ...[].concat(why)) : null, h('ol', null, ...steps.map(s => h('li', null, ...[].concat(s)))));
  root.replaceChildren(h('div', { class: 'page playbook' },
    h('div', { class: 'box' }, h('h1', null, 'Playbook'), h('p', { class: 'muted' }, 'The rules of your system. The numbers beside them are yours and update as you play.')),
    rule('1. Convert like a machine', E ? ['From 90%+ winning with 5s+ left you win ', n(E.conv.won, 0, '%'), ` (${E.conv.lostTime} lost on time, ${E.conv.lostBoard} on the board, ${E.conv.drawn} drawn).`] : null,
      'Compare clocks first. Ahead by 3s+? You only need safe moves, not mate.', 'Trade only through recaptures that are safe to premove.',
      'Behind on the clock? Take their last pawns and pieces first: a flag against a bare king (or king and minor) is only a draw.',
      'Mate with ladders (two rooks, queen + rook). With a lone queen, box the king a knight\'s move away, then walk your king in.',
      ['Near their king, give checks instead of quiet moves: a check can never stalemate. ', B ? ['You stalemated a lost opponent ', n(B.stalemated, 0), ' times.'] : '']),
    rule('2. Their last move first', E ? ['Ignoring the threat from their last-moved piece is ', n(E.threatShare, 0, '%'), ' of your blunders; moving onto attacked squares ', n(E.moveIntoShare, 0, '%'), '.'] : null,
      'Eyes go to their highlighted square before your own plan: what does that piece hit now, and what did it uncover behind it?',
      'While dragging, look at the destination square: does a pawn, knight or bishop hit it?', 'Only with 10s+ and nothing forced: one glance at your loose pieces and theirs.'),
    rule('3. Premoves', E ? ['Your blunder rate: ', n(E.bySpent[0].rate, 1, '%'), ' on premoves vs ', n(E.bySpent[4].rate, 1, '%'), ' on 2s+ thinks. Thinking longer does not save you.'] : null,
      'Chain premoves only when they have no check and no capture that changes your next move: opening shell, king walks, pawn pushes.',
      'Premove a recapture only if they have no in-between check or capture. Ask: can their capturing piece give check or hit something bigger instead?',
      'Otherwise hover: hold the piece over its square and release when their move allows it.',
      'Under 1 second, spend premoves only on checks, king moves and pawn pushes.'),
    rule('4. Opening shell', B ? ['You reach move 10 with ', n(B.m10, 1, 's'), ' (opponents ', n(B.o10, 1, 's'), '). Target 26s+.'] : null,
      'White: g3, Bg2, e3, Ne2, O-O, d3. Castle before d3.', 'Black: …b6, …Bb7, …e6 before anything hits f7. Never an early …f5 while they have Bd3 and Qh5.',
      'When the long diagonal opens, the side to move captures first. Don\'t open it unless your bishop is defended or it\'s your move after it opens.'),
    rule('5. Tricks', E ? ['After your risky moves opponents err back ', n(E.tricks[1].err, 0, '%'), ' of the time, but only ', n(E.tricks[1].payoff, 0, '%'), ' fully pay off.'] : null,
      'Worse on the board or 3s+ behind on the clock: tricks are fine, variance helps you.', 'Equal: only low-risk tricks, mostly when they are under 6s.', 'Winning or 3s+ ahead: no tricks. Simplify and premove.',
      'Flagging them? Keep a pawn on the board so their timeout counts as a win.'),
    rule('6. Sessions', B ? ['Your score after 3 straight losses: ', n(B.tilt[3].score, 0, '%'), '; after 4+: ', n(B.tilt[4].score, 0, '%'), '.'] : null,
      'Warm up: two ultrabullet games and five minutes of your drills.', 'Blocks of about 25 games.', '3 losses in a row: 30-minute break. Second time in a day: stop. −40 in a session: stop.',
      'Settings on chess.com: premoves on, always promote to queen, piece animation off. Same mouse, wired internet.'),
    h('p', { class: 'muted small' }, 'Fair play: use hypechess only between games. Never run it, or any engine, while a rated game is in progress.'),
  ));
}

export async function settings(root) {
  const sel = (k, def, opts, apply) => { const e = h('select', { class: 'select' }, ...opts.map(([v, t]) => h('option', { value: v }, t))); e.value = String(prefs.get(k, def)); e.onchange = () => { const v = /^-?\d+$/.test(e.value) ? +e.value : e.value === 'true' ? true : e.value === 'false' ? false : e.value; prefs.set(k, v); apply && apply(v); toast('Saved', 'ok'); }; return e; };
  const D = document.documentElement;
  const theme = sel('theme', 'dark', [['dark', 'Dark'], ['light', 'Light']], v => D.dataset.theme = v);
  const piece = sel('piece', 'alpha', [["alpha", "Alpha"], ["cburnett", "Cburnett (Lichess)"], ["merida", "Merida"], ["pirouetti", "Pirouetti"], ["chessnut", "Chessnut"], ["fantasy", "Fantasy"]], v => D.dataset.piece = v);
  const board = sel('board', 'walnut', [["walnut", "Walnut"], ["wood4", "Wood"], ["wood", "Wood (orange)"], ["wood2", "Wood (olive)"], ["wood3", "Wood and steel"], ["maple", "Maple"], ["maple2", "Maple (light)"], ["marble", "Marble (green)"], ["blue-marble", "Blue marble"], ["blue3", "Ice"], ["blue2", "Blue slate"], ["metal", "Metal"], ["leather", "Leather"], ["olive", "Olive"], ["canvas", "Canvas"], ["grey", "Grey"], ["green-plastic", "Green plastic"], ["brown", "Brown"], ["blue", "Blue"], ["green", "Green"], ["purple", "Purple"]], v => D.dataset.board = v);
  const anim = sel('anim', 80, [[0, 'Off (fastest)'], [80, 'Fast'], [200, 'Normal']]);
  const coords = sel('coords', true, [[true, 'Show'], [false, 'Hide']]);
  const queen = sel('autoQueen', true, [[true, 'Always queen'], [false, 'Let me choose']]);
  const vol = h('input', { type: 'range', min: 0, max: 100, value: prefs.get('volume', 70) }); vol.onchange = () => { prefs.set('volume', +vol.value); play('move'); };
  const size = h('input', { type: 'range', min: 60, max: 100, value: prefs.get('boardSize', 100) });
  size.oninput = () => { prefs.set('boardSize', +size.value); D.style.setProperty('--board-scale', size.value / 100); };
  const preview = h('div', { class: 'board-wrap small-board' }, h('div', { class: 'cg-board-el' }));
  setTimeout(() => import('../board.js').then(b => b.makeBoard(preview.firstChild, { fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R', viewOnly: true })), 0);
  const exp = h('button', { class: 'button button-empty' }, 'Copy progress backup');
  exp.onclick = async () => { const keys = (await kv.keys()).filter(k => /^(deck|hist|conv|mates|spar|shell|custom|shellmoves):/.test(k)); const o = {}; for (const k of keys) o[k] = await kv.get(k); try { await navigator.clipboard.writeText(JSON.stringify(o)); toast('Progress copied to clipboard', 'ok'); } catch (e) { toast('Clipboard blocked', 'bad'); } };
  const imp = h('textarea', { class: 'input', rows: 3, placeholder: 'Paste a progress backup here' });
  const impB = h('button', { class: 'button button-empty' }, 'Restore backup');
  impB.onclick = async () => { try { const o = JSON.parse(imp.value); for (const [k, v] of Object.entries(o)) await kv.set(k, v); toast('Progress restored', 'ok'); } catch (e) { toast('That is not a valid backup', 'bad'); } };
  const wipe = h('button', { class: 'button button-red' }, 'Delete this player\'s cached games');
  wipe.onclick = async () => { for (const k of await kv.keys()) if (k.includes(key().split(':')[1])) await kv.del(k); toast('Cleared. Reload to sync again.'); };
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'box form' }, h('h1', null, 'Settings'),
    h('h2', null, 'Board'), h('div', { class: 'settings-grid' }, h('div', null,
      h('label', null, 'Pieces', piece), h('label', null, 'Board', board), h('label', null, 'Theme', theme), h('label', null, 'Board size', size)), preview),
    h('h2', null, 'Moves and sound'), h('label', null, 'Piece animation', anim), h('label', null, 'Coordinates', coords), h('label', null, 'Promotion', queen), h('label', null, 'Sound volume', vol),
    h('h2', null, 'Your progress'), h('p', { class: 'muted small' }, 'Drill progress lives in this browser. Copy a backup to move it to another device.'), h('div', { class: 'row' }, exp), imp, impB,
    h('h2', null, 'Data'), wipe,
    h('h2', null, 'About'), h('p', { class: 'muted small' }, 'hypechess is free software (AGPL-3.0). Board: chessground (Lichess). Rules: chess.js. Engine: Stockfish 17.1 lite. Game data: chess.com Published-Data API and your own PGN files.'))));
}
