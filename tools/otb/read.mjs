// hypechess — tournament database, step 1: one month of the Lichess broadcasts (PGN) → one line a game and its moves, one byte each.
// node tools/otb/read.mjs <out folder> <month.pgn.zst> …
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { Mini } from '../../site/js/otb/codec.js';
const [out, ...files] = process.argv.slice(2), M = new Mini(), RES = { '1-0': 1, '0-1': 2, '1/2-1/2': 3 }; fs.mkdirSync(out, { recursive: true });
// the clock of the whole game decides: blitz up to 10 minutes, rapid under an hour (as FIDE counts, 60 moves)
const speed = (tc, ev) => { const m = /^(?:\d+\/)?(\d+)(?:\+(\d+))?/.exec(tc || ''); if (m && +m[1] >= 60) { const s = +m[1] + 60 * (+m[2] || 0); return s <= 600 ? 'b' : s < 3600 ? 'r' : 's'; } return /blitz|bullet|titled tuesday/i.test(ev) ? 'b' : /rapid|freestyle friday/i.test(ev) ? 'r' : 's'; };
const clean = s => (s || '').replace(/[\t\n\r]+/g, ' ').replace(/\\"/g, '"').trim();
for (const file of files) {
  const name = path.basename(file).match(/\d{4}-\d{2}/)[0], dest = path.join(out, name); if (fs.existsSync(dest + '.tsv')) continue;
  const B = zlib.zstdDecompressSync(fs.readFileSync(file)), lines = [], mv = []; let at = 0, all = 0, cut = 0; const gone = {}; const no = k => { gone[k] = (gone[k] || 0) + 1; };
  while (at < B.length) {
    let end = B.indexOf('\n\n[Event ', at); end = end < 0 ? B.length : end + 2; const t = B.toString('utf8', at, end); at = end; if (!t.includes('[Event ')) continue; all++;
    const H = {}; for (const m of t.matchAll(/^\[(\w+) "(.*)"\]\r?$/gm)) H[m[1]] = m[2]; const ev = clean(H.BroadcastName || H.Event);
    if (H.Variant && H.Variant !== 'Standard' || H.FEN) { no('other start'); continue; } const w = clean(H.White), b = clean(H.Black); if (!w || !b || w === '?' || b === '?') { no('no names'); continue; }
    if (/\b(TCEC|CCC|engine|computer chess)\b/i.test(ev) || H.WhiteTitle === 'BOT' || H.BlackTitle === 'BOT') { no('engines'); continue; }
    const body = t.slice(t.indexOf('\n\n')).replace(/\{[^}]*\}/g, ' ').replace(/\([^()]*\)/g, ' '), code = []; M.reset(); let ok = true;
    for (const x of body.match(/[NBRQKa-h][a-h1-8x]{1,5}(?:=[NBRQ])?|O-O(?:-O)?/g) || []) { const k = M.san(x), i = k < 0 ? -1 : M.write(k); if (i < 0) { ok = false; break; } code.push(i); M.play(k); } if (!ok) cut++;
    if (code.length < 8) { no('too short'); continue; } const num = x => Math.max(0, parseInt(x, 10) || 0), date = (H.UTCDate || H.Date || '').replace(/\D/g, '').slice(0, 8), own = (H.Date || '').replace(/\D/g, '').slice(0, 8);
    lines.push([w, b, num(H.WhiteFideId), num(H.BlackFideId), num(H.WhiteElo), num(H.BlackElo), H.WhiteTitle || '', H.BlackTitle || '', RES[H.Result] || 0, own.length === 8 && !/^0/.test(own) ? own : date, ev, clean(H.Round), speed(H.TimeControl, ev + ' ' + (H.Event || '')), code.length].join('\t')); mv.push(Buffer.from(code));
  }
  fs.writeFileSync(dest + '.bin', Buffer.concat(mv)); fs.writeFileSync(dest + '.tsv', lines.join('\n') + '\n'); console.log(name, all, 'games,', lines.length, 'kept', JSON.stringify(gone), cut, 'cut short');
}
