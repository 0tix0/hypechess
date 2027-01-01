// hypechess — analysis: files. What you keep: openings, students' lessons, reports on opponents. Each has chapters, can be practised from memory and sent as a link (AGPL-3.0-or-later)
// All of it is one part of the account, 'train:files' (js/saves.js merges it file by file, the newer copy wins).
import { h, kv, toast, bus } from '../../util.js';
import * as Tree from '../../tree.js';
import { text as lineText, seen } from '../../otb/book.js';
import { played } from '../../otb/db.js';
import { play as sound, moveSound } from '../../sound.js';

const KEY = 'train:files', id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6), today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5), GAP = [1, 3, 7, 16, 35, 90];
const at4 = fen => fen.split(' ').slice(0, 4).join(' '), b64 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const zip = async (x, T) => new Uint8Array(await new Response(new Blob([x]).stream().pipeThrough(T)).arrayBuffer());
export const packLesson = async f => b64(await zip(new TextEncoder().encode(JSON.stringify({ n: f.name, s: f.side, c: f.ch.map(c => [c.name, c.pgn]) })), new CompressionStream('deflate-raw')));
export async function openLesson(t) { const s = atob(t.replace(/-/g, '+').replace(/_/g, '/')), b = Uint8Array.from(s, c => c.charCodeAt(0)), x = JSON.parse(new TextDecoder().decode(await zip(b, new DecompressionStream('deflate-raw')))); if (!Array.isArray(x.c) || !x.c.length) throw new Error('empty'); return { name: String(x.n || 'Lesson').slice(0, 80), side: x.s === 'b' ? 'b' : 'w', ch: x.c.slice(0, 64).map(([n, p]) => ({ id: id(), name: String(n).slice(0, 80), pgn: String(p) })) }; }

export function files(cx) {
  const el = h('div', { class: 'tab' }); let D = null, f = null, ch = null, timer = 0, form = null, board = null, gap = null; // gap: the list of gaps that is shown, { x: its file, L }
  const load = async () => { D = await kv.get(KEY, null) || { v: 1, files: [] }; return D; }, live = () => D.files.filter(x => !x.del).sort((a, b) => b.at - a.at), save = async x => { if (x) x.at = Date.now(); await kv.set(KEY, D); };
  const onSaves = () => load().then(() => { if (f) f = D.files.find(x => x.id === f.id && !x.del) || null; if (!f) ch = null; else if (ch) { const was = ch.pgn; ch = f.ch.find(c => c.id === ch.id) || null; if (ch && ch.pgn !== was && !timer && !drill && cx.root() === board) { board = null; openCh(ch); return; } } if (el.isConnected && !form) draw(); }); cx.bin(bus.on('saves', onSaves) || (() => {}));
  const info = () => ({ event: f ? f.name : 'Analysis', ...cx.tags() });
  // changes on the board go into the chapter that is open
  function edited() { if (!f || !ch) return; clearTimeout(timer); timer = setTimeout(store, 700); }
  // board: the tree this chapter was opened as. Any other board is never written into it
  async function store() { clearTimeout(timer); timer = 0; if (!f || !ch || cx.root() !== board) return; const p = Tree.toPgn(cx.root(), info()); if (p !== ch.pgn) { ch.pgn = p; await save(f); } }
  const openCh = async c => { await store(); const g = Tree.fromPgn(c.pgn)[0]; board = g ? g.root : Tree.root(); ch = c; cx.load(board, { tags: g ? g.tags : {}, side: f.side, chapter: true }); draw(); };
  const dues = x => { let n = 0; const t = today(), D1 = x.due || {}; for (const k of mine(x).keys()) if (!D1[k] || D1[k][1] <= t) n++; return n; };
  // every position of this file where it is your move, with the ways that lead there. A move marked as a mistake is not one to learn
  const cache = new Map(); function mine(x) { const sig = x.id + x.at + x.side; if (cache.has(x.id) && cache.get(x.id).sig === sig) return cache.get(x.id).m; const m = new Map(); for (const c of x.ch) { const g = Tree.fromPgn(c.pgn)[0]; if (!g) continue; Tree.walk(g.root, n => { const good = n.fen.split(' ')[1] === x.side ? n.kids.filter(y => !(y.nags || []).some(z => z === 2 || z === 4 || z === 6)) : []; if (good.length) { const k = at4(n.fen), o = m.get(k); if (!o) m.set(k, { n, ok: new Set(good.map(y => y.uci)) }); else good.forEach(y => o.ok.add(y.uci)); } }); } cache.set(x.id, { sig, m }); return m; }

  function ask1(title, v, done) { // name, folder and side, in place
    const name = h('input', { class: 'in', value: v.name || '', placeholder: 'Name', 'aria-label': 'Name', maxlength: 80 }), group = h('input', { class: 'in', value: v.group || '', placeholder: 'Folder, such as a student', 'aria-label': 'Folder', list: 'folders', maxlength: 60 }); let side = v.side || cx.side();
    const pick = h('div', { class: 'pick' }), paint = () => pick.replaceChildren(...[['w', 'White'], ['b', 'Black']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': side === k, onclick: () => { side = k; paint(); } }, t))); paint();
    form = h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); if (!name.value.trim()) return name.focus(); form = null; done({ name: name.value.trim(), group: group.value.trim(), side }); } }, h('h3', { class: 'sub' }, title), name, group, h('datalist', { id: 'folders' }, ...[...new Set(['Openings', 'Students', 'Opponents', ...live().map(x => x.group).filter(Boolean)])].map(x => h('option', { value: x }))), h('div', { class: 'row' }, h('span', null, 'To learn as'), pick), h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Save'), h('button', { class: 'btn plain', type: 'button', onclick: () => { form = null; draw(); } }, 'Cancel'))); draw(); name.focus(); name.select();
  }
  // shown: the board already shows its first chapter. Otherwise none is open, or the board would be written into it
  const add = async (v, chs, shown = false) => { const x = { id: id(), name: v.name, group: v.group, side: v.side, at: 0, ch: chs, due: {}, ...(v.from ? { from: v.from } : {}) }; D.files.push(x); await save(x); f = x; ch = shown ? chs[0] : null; if (shown) board = cx.root(); return x; };
  const btn = (t, fn, cls = 'btn plain') => h('button', { type: 'button', class: cls, onclick: fn }, t), copy = (t, ok) => navigator.clipboard.writeText(t).then(() => toast(ok), () => toast('Your browser did not allow copying.', 'bad'));
  const pgnOf = x => x.ch.map(c => c.pgn).join('\n'), down = (name, t) => { const a = h('a', { href: URL.createObjectURL(new Blob([t], { type: 'application/x-chess-pgn' })), download: name.replace(/[^\w -]+/g, '') + '.pgn' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  function addPgn() { const t = h('textarea', { class: 'in', placeholder: 'Paste a PGN. Every game in it becomes a chapter', 'aria-label': 'PGN' }), up = h('input', { type: 'file', accept: '.pgn,text/plain', 'aria-label': 'PGN file', onchange: async () => { t.value = await up.files[0].text(); } }), e1 = h('p', { class: 'err' });
    form = h('form', { class: 'stack', onsubmit: async e => { e.preventDefault(); const G = Tree.fromPgn(t.value).slice(0, 200); if (!G.length) { e1.textContent = 'There are no moves in this text.'; return; } form = null; for (const g of G) f.ch.push({ id: id(), name: nameOf(g.tags, f.ch.length + 1), pgn: Tree.toPgn(g.root, { event: g.tags.Event, white: g.tags.White, black: g.tags.Black, result: g.tags.Result, date: g.tags.Date }) }); await save(f); draw(); } }, h('h3', { class: 'sub' }, 'Add games'), t, up, e1, h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Add'), btn('Cancel', () => { form = null; draw(); }))); draw(); t.focus(); }
  const nameOf = (T, i) => (T.White && T.White !== '?' ? `${T.White} - ${T.Black || '?'}` : T.Event && !/^(\?|hypechess)/i.test(T.Event) ? T.Event : `Chapter ${i}`).slice(0, 80);

  const rival = () => { const o = cx.opponent && cx.opponent(); return o && o.book && f && o.colour !== f.side ? o : null; }; // only when they have the other colour
  async function draw() {
    if (!D) await load(); if (form) return el.replaceChildren(form); if (drill) return;
    if (!f) { const L = live(), G = new Map(); for (const x of L) { const k = x.group || 'No folder'; if (!G.has(k)) G.set(k, []); G.get(k).push(x); } const due = L.reduce((a, x) => a + dues(x), 0);
      el.replaceChildren(h('div', { class: 'row tight' }, btn('Save this analysis', () => ask1('Save this analysis', { group: 'Openings' }, async v => { const t = cx.tags(); await add(v, [{ id: id(), name: nameOf({ White: t.white, Black: t.black }, 1), pgn: Tree.toPgn(cx.root(), t) }], true); draw(); toast('Saved. What you change from now on is saved by itself.'); }), 'btn'), due ? btn(`Practise all, ${due} due`, () => practise(L)) : '', D.streak && D.streak.day >= today() - 1 && D.streak.n > 1 ? h('span', { class: 'dim' }, `${D.streak.n} days in a row`) : ''),
        ...(L.length ? [...G].flatMap(([g, X]) => [h('h3', { class: 'sub' }, g), ...X.map(x => { const n = dues(x); return h('button', { type: 'button', class: 'l1', onclick: () => { f = x; ch = null; draw(); } }, h('span', null, x.name), h('span', { class: 'dim n' }, n ? `${n} due` : `${x.ch.length} ${x.ch.length === 1 ? 'chapter' : 'chapters'}`)); })]) : [h('p', { class: 'dim' }, 'Keep openings, lessons and opponents here. Practise them from memory, or send one to a student as a link.')])); return; }
    if (gap && gap.x.id === f.id) return gapList(); const n = dues(f), all = mine(f).size;
    el.replaceChildren(h('div', { class: 'row tight' }, h('button', { type: 'button', class: 'link', onclick: async () => { await store(); f = ch = null; draw(); } }, 'All files')), h('h2', { style: 'margin:6px 0 2px' }, f.name), h('p', { class: 'dim small' }, f.group || 'No folder', `, to learn as ${f.side === 'w' ? 'White' : 'Black'}`, all ? `, ${all - n} of ${all} moves known` : ''),
      h('div', { class: 'row tight' }, all ? btn(n ? `Practise, ${n} due` : 'Practise again', () => practise([f], !n), 'btn') : '', btn('Copy link for a student', async () => { await store(); const u = location.origin + '/analysis/~lesson#' + await packLesson(f); if (u.length > 60000) return toast('This file is too long for a link. Send the PGN.', 'bad'); copy(u, 'Link copied. It holds the whole file.'); })),
      h('div', { style: 'margin:12px 0' }, ...f.ch.map((c, i) => h('div', { class: 'l2' + (c === ch ? ' on' : '') }, h('button', { type: 'button', class: 'l1', onclick: () => openCh(c) }, h('span', null, h('span', { class: 'dim n' }, i + 1 + ' '), c.name)), c === ch ? h('button', { type: 'button', class: 'link', onclick: () => { const t = prompt('Name of this chapter', c.name); if (t && t.trim()) { c.name = t.trim().slice(0, 80); save(f).then(draw); } } }, 'Rename') : '', c === ch && f.ch.length > 1 ? h('button', { type: 'button', class: 'link', onclick: async () => { if (!confirm(`Delete the chapter ${c.name}?`)) return; f.ch = f.ch.filter(x => x !== c); ch = null; await save(f); draw(); } }, 'Delete') : ''))),
      h('div', { class: 'row tight' }, btn('Add this board as a chapter', async () => { await store(); const t = cx.tags(), c = { id: id(), name: nameOf({ White: t.white, Black: t.black }, f.ch.length + 1), pgn: Tree.toPgn(cx.root(), t) }; f.ch.push(c); ch = c; board = cx.root(); await save(f); draw(); }), btn('Add PGN', addPgn), all ? btn('Find gaps', async () => { await store(); showGaps(f); }) : '', all && rival() ? btn(`Gaps against ${rival().short}`, async () => { await store(); showGaps(f, rival()); }) : ''),
      h('div', { class: 'row tight' }, h('button', { type: 'button', class: 'link', onclick: () => ask1('Change this file', f, async v => { Object.assign(f, v); await save(f); draw(); }) }, 'Change name, folder or side'), h('button', { type: 'button', class: 'link', onclick: () => down(f.name, pgnOf(f)) }, 'Download PGN'), h('button', { type: 'button', class: 'link', onclick: async () => { if (!confirm(`Delete ${f.name}? It cannot be brought back.`)) return; const i = D.files.indexOf(f); D.files[i] = { id: f.id, del: 1, at: Date.now() }; f = ch = null; await save(); draw(); } }, 'Delete')));
  }

  // ---------- from memory ----------
  let drill = null;
  function practise(L, again) {
    const t = today(), Q = []; for (const x of L) for (const [k, v] of mine(x)) { const d = (x.due || {})[k]; if (again || !d || d[1] <= t) Q.push({ x, k, ...v }); } Q.sort((a, b) => a.n.ply - b.n.ply); if (!Q.length) return toast('Nothing is due today.');
    const order = [], left = new Set(Q); while (left.size) { let q = [...left][0]; for (;;) { left.delete(q); order.push(q); const nx = [...left].find(y => y.x === q.x && y.n.up && y.n.up.up && y.n.up.up === q.n); if (!nx) break; q = nx; } } // along a line as far as it goes, then the next one
    drill = { L: order, i: -1, n: order.length, right: 0, miss: false }; cx.drill({ answer, end: stop }); next();
  }
  const box = (...k) => el.replaceChildren(h('div', { class: 'stack' }, ...k)), stop = () => { const had = drill; drill = null; cx.drill(null); if (had) draw(); };
  function next() {
    const q = drill.L[++drill.i]; if (!q) return finish(); drill.q = q; drill.miss = false; const from = q.n.up; if (from) { cx.place(from, q.x.side, true); drill.t = setTimeout(() => { if (drill && drill.q === q) { cx.place(q.n, q.x.side); moveSound(q.n.san); } }, drill.i && drill.L[drill.i - 1].n === from.up ? 260 : 600); } else cx.place(q.n, q.x.side); panel('Your move.');
  }
  function panel(t, cls) { const q = drill.q, way = Tree.pathTo(q.n).map(n => n.uci); box(h('p', { class: 'dim small' }, `${q.x.name}, ${drill.n - drill.i} left`), h('div', { class: 'bar', style: 'margin:0' }, h('i', { style: `width:${100 * drill.i / drill.n}%` })), h('p', { class: 'result ' + (cls || '') }, t), q.n.up && Tree.pathTo(q.n)[0].up.fen.startsWith('rnbqkbnr/pppppppp') ? h('p', { class: 'dim' }, lineText(way)) : '', h('div', { class: 'row' }, btn('Show the move', () => { drill.miss = true; cx.hint([...q.ok][0], 'green'); }), btn('Stop', stop))); }
  async function answer(u) {
    const q = drill.q, x = q.x, good = q.ok.has(u) || (u.length === 5 && q.ok.has(u.slice(0, 4))), due = x.due ||= {}; if (!good) { drill.miss = true; sound('no'); cx.place(q.n, x.side); cx.hint([...q.ok][0], 'green'); panel('Not in your file. Play the marked move.', 'bad'); return; }
    const was = due[q.k] || [0, 0]; if (drill.miss) { due[q.k] = [0, today()]; if (!q.again) { drill.L.push({ ...q, again: true }); drill.n++; } } else { due[q.k] = [Math.min(was[0] + 1, GAP.length), today() + GAP[Math.min(was[0], GAP.length - 1)]]; drill.right++; } sound('yes'); const k = q.n.kids.find(y => y.uci === u); if (k) cx.place(k, x.side, true); drill.t = setTimeout(() => { if (drill) next(); }, k && k.text ? 1500 : 380);
  }
  async function finish() { const d = drill, t = today(), s = D.streak || { n: 0, day: 0 }; if (s.day !== t) D.streak = { n: s.day === t - 1 ? s.n + 1 : 1, day: t }; const X = new Set(d.L.map(q => q.x)); for (const x of X) x.at = Date.now(); await kv.set(KEY, D); drill = null; cx.drill(null); el.replaceChildren(h('div', { class: 'stack' }, h('p', { class: 'result' }, 'Done for today'), h('p', null, `${d.right} of ${d.L.length} from memory${D.streak.n > 1 ? `, ${D.streak.n} days in a row` : ''}.`), h('div', { class: 'row' }, btn('Back to the files', () => draw(), 'btn')))); }

  // replies from tournament games that this file has no answer to. How often one comes up: the share of each reply on the way, multiplied
  // them: the opponent being prepared for. Then their own games are asked instead
  async function gaps(x, onProgress, them) {
    const least = them ? 2 : 20, from = async way => (them ? seen(them.book, way) : played(way));
    const at = new Map(), START = Tree.root().fen; // position → { way, p, has }
    for (const c of x.ch) { const g = Tree.fromPgn(c.pgn)[0]; if (!g || g.root.fen !== START) continue; Tree.walk(g.root, n => { if (n.fen.split(' ')[1] === x.side) return; const k = at4(n.fen), o = at.get(k); if (!o) at.set(k, { n, has: new Set(n.kids.map(y => y.uci)) }); else n.kids.forEach(y => o.has.add(y.uci)); }); }
    const L = [...at.values()].sort((a, b) => a.n.ply - b.n.ply).slice(0, 240), share = new Map(), out = []; let i = 0;
    for (const { n, has } of L) {
      onProgress(i++ / L.length); if (cx.gone()) return []; const way = Tree.pathTo(n).map(y => y.uci), r = await from(way); if (!r || r.n < least) continue;
      let p = 1; for (let m = n; m.up; m = m.up) if (m.up.fen.split(' ')[1] !== x.side) p *= share.get(at4(m.up.fen) + m.uci) ?? .01; for (const y of r.moves) share.set(at4(n.fen) + y.uci, y.n / r.n);
      if (!has.size && n.up && way.length >= 16) continue; // the file ends here on purpose
      for (const y of r.moves) if (!has.has(y.uci) && y.n / r.n >= .04) out.push({ line: [...way, y.uci], p: p * y.n / r.n, n: y.n });
    }
    return out.sort((a, b) => b.p - a.p).slice(0, 12);
  }
  async function showGaps(x, them = null) {
    const bar = h('i'); gap = { x, them, L: null, bar: h('div', { class: 'stack' }, h('p', { class: 'dim' }, them ? `Comparing with the games of ${them.short}` : 'Comparing with the tournament games'), h('div', { class: 'bar' }, bar)) }; const mine1 = gap; gapList();
    const L = await gaps(x, f => { bar.style.width = 100 * f + '%'; }, them).catch(() => null); if (cx.gone() || gap !== mine1) return; gap.bar = null; gap.L = L; if (el.isConnected && !form && !drill) draw();
  }
  // a line of the list opens in the chapter it belongs to, so the answer you play is kept in the file
  async function answerIt(g) { const way = g.line.slice(0, -1); let best = null, far = -1; for (const c of f.ch) { const t = Tree.fromPgn(c.pgn)[0]; if (!t || t.root.fen !== Tree.root().fen) continue; let n = t.root, i = 0; for (; i < way.length; i++) { const k = n.kids.find(y => y.uci === way[i]); if (!k) break; n = k; } if (i > far) { far = i; best = c; } } if (best && ch !== best) await openCh(best); cx.go(g.line); cx.turn(f.side); edited(); }
  function gapList() {
    const L = gap.L, back = h('button', { type: 'button', class: 'link', onclick: () => { gap = null; draw(); } }, 'Back to the file'), again = gap.bar ? '' : h('button', { type: 'button', class: 'link', onclick: async () => { await store(); showGaps(f, gap && gap.them); } }, 'Look again'), body = gap.bar || h('div', { class: 'stack' }); el.replaceChildren(h('div', { class: 'row tight' }, back, again), h('h2', { style: 'margin:6px 0 2px' }, gap.them ? `Not answered yet against ${gap.them.short}` : 'Not answered yet'), body); if (gap.bar) return;
    body.replaceChildren(h('p', { class: 'dim small' }, !L ? 'The tournament games could not be loaded. Try again in a moment.' : L.length ? `${gap.them ? `Moves of ${gap.them.short}` : 'Replies from tournament games'} that this file has no answer to, and how often you will meet them. Click one and play your answer.` : 'Every common reply has an answer in this file.'), h('div', null, ...(L || []).map(g => h('button', { type: 'button', class: 'l1', onclick: () => answerIt(g) }, h('span', null, lineText(g.line)), h('b', { class: 'n' }, g.p >= .01 ? Math.round(100 * g.p) + '%' : 'under 1%')))));
  }
  return { el, open: () => !!ch, show: () => { if (!drill) draw(); }, edited, store, close: () => { if (drill) { clearTimeout(drill.t); drill = null; } store(); }, leave: async () => { const s = store(); ch = null; await s; if (el.isConnected && !drill) draw(); },
    // a file made of lines: [{ name, line, note, best }]
    async addLines(name, group, side, L) { if (!D) await load(); if (!L.length) return toast('There is nothing to save yet.', 'bad'); const chs = L.map(x => { const r = Tree.root(); let n = r; for (const u of x.line) n = Tree.add(n, u) || n; n.text = x.note; for (const u of x.best || []) { const k = Tree.add(n, u); if (!k) break; n = k; } return { id: id(), name: x.name, pgn: Tree.toPgn(r, { event: name }) }; }); await add({ name, group, side }, chs); cx.tab('files'); draw(); toast('Saved in Files.'); },
    // a lesson that came as a link
    async lesson(t) { if (!D) await load(); ch = null; const x = await openLesson(t); let n = 5381; for (const c of t) n = (Math.imul(n, 33) + c.charCodeAt(0)) | 0; const from = t.length + ':' + n, old = D.files.find(y => !y.del && y.from === from); if (old) f = old; else await add({ ...x, group: 'Lessons', from }, x.ch); await openCh(f.ch[0]); } };
}
