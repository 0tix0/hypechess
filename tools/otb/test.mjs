// hypechess — is the small board right? Every move of real games against chess.js, and every game written and read back. node tools/otb/test.mjs <month.pgn.zst> [games]
import fs from 'node:fs'; import zlib from 'node:zlib'; import { Mini } from '../../site/js/otb/codec.js'; import { Chess } from '../../site/vendor/lib/chess-1.4.0.js';
const T = zlib.zstdDecompressSync(fs.readFileSync(process.argv[2])).subarray(0, 24e6).toString('utf8').split(/\n\n(?=\[Event )/), want = +process.argv[3] || 400, step = Math.max(1, Math.floor(T.length / want)), A = new Mini(), B = new Mini(), t0 = Date.now(); let n = 0, ply = 0, bad = 0;
const oops = t => { if (bad++ < 5) console.log('WRONG', t); };
for (let i = 0; i < T.length; i += step) {
  const g = T[i]; if (/\[(FEN|SetUp) /.test(g)) continue; const S = g.slice(g.indexOf('\n\n')).replace(/\{[^}]*\}/g, ' ').match(/[NBRQKa-hO][^\s.]*[1-8O][^\s]*/g) || [], c = new Chess(), out = []; A.reset(); n++;
  for (const t of S) { let m; try { m = c.move(t); } catch (e) { break; } const k = A.san(t), u = m.from + m.to + (m.promotion || ''); if (k < 0 || A.uci(k) !== u) { oops(`${t}: ${u} / ${k < 0 ? 'none' : A.uci(k)}`); break; } if (A.name(k) !== m.san.replace(/[+#]/g, '')) oops(`name ${m.san} / ${A.name(k)}`); const w = A.write(k); if (w < 0) oops('write ' + t); out.push(w); A.play(k); ply++;
    const x = B.fen(c.fen()).key(), y = A.key(); if (x[0] !== y[0] || x[1] !== y[1]) { oops('key ' + c.fen()); break; } if (A.check() !== c.inCheck()) oops('check ' + c.fen());
    if (ply % 9 === 0) { const N = A.gen(), legal = new Set(c.moves({ verbose: true }).map(q => q.from + q.to + (q.promotion || ''))); let q = 0; B.copy(A); for (let j = 0; j < N; j++) { const z = B.read(j); if (B.legal(z)) { q++; if (!legal.has(B.uci(z))) oops('extra ' + B.uci(z) + ' ' + c.fen()); } } if (q !== legal.size) oops(`count ${q}/${legal.size} ${c.fen()}`); } }
  B.reset(); for (const w of out) { const k = B.read(w); if (k < 0) { oops('read'); break; } B.play(k); } if (out.length && B.key().join() !== A.key().join()) oops('end');
}
console.log(`${n} games, ${ply} moves, ${bad} wrong, ${((Date.now() - t0) / 1000).toFixed(0)} s`); process.exit(bad ? 1 : 0);
