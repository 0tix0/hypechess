// Tools that build the ready-made clones in site/data/clones (needs onnxruntime-node, a native Stockfish and li_<name>.ndjson from the Lichess games API; paths below are for the machine that runs it).
import fs from 'fs'; import { spawn } from 'child_process'; import { createRequire } from 'module';
const ort = createRequire(import.meta.url)('onnxruntime-node');
import { feeds, decode } from '/home/claude/hypechess/site/js/brain/maia-encode.js';
export const J = '/home/claude/hypechess/site/js/';
const S = await ort.InferenceSession.create(process.env.MODEL || '/home/claude/hypechess/site/models/maia3-5m.int8.onnx', { intraOpNumThreads: 2 });
export const M = { load: async () => {}, async run(items, cb = () => {}) { const out = []; for (let i = 0; i < items.length; i += 32) { const c = items.slice(i, i + 32); out.push(...decode(c, await S.run(feeds(c, ort.Tensor)))); cb(out.length, items.length); } return out; } };
export class SF { constructor() { this.p = spawn('/home/claude/bench/sf/stockfish/stockfish-ubuntu-x86-64-avx2'); this.b = ''; this.p.stdout.on('data', d => { this.b += d; let i; while ((i = this.b.indexOf('\n')) >= 0) { const l = this.b.slice(0, i); this.b = this.b.slice(i + 1); this.on && this.on(l); } }); this.s('uci'); this.s('setoption name Hash value 64'); }
  s(x) { this.p.stdin.write(x + '\n'); }
  // → Map uci → win chance (0..1) for the side to move
  go(fen, { nodes, k, only }) { return new Promise(r => { const m = new Map(); this.on = l => { if (l.startsWith('bestmove')) { this.on = null; r(m); } else { const q = / score (cp|mate) (-?\d+).* pv (\S+)/.exec(l); if (q) m.set(q[3], q[1] === 'mate' ? (+q[2] > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.00368208 * +q[2]))); } }; this.s('setoption name MultiPV value ' + k); this.s('position fen ' + fen); this.s(`go nodes ${nodes}` + (only ? ' searchmoves ' + only.join(' ') : '')); }); }
  quit() { this.s('quit'); } }
const HOW = { mate: 'checkmated', resign: 'resigned', outoftime: 'timeout', timeout: 'abandoned', stalemate: 'stalemate', draw: 'agreed' };
export function games(n) {
  if (n === 'bus') return JSON.parse(fs.readFileSync('/home/claude/hypechess/site/data/cc/bus/games.json'));
  return fs.readFileSync(`/home/claude/bench/li_${n}.ndjson`, 'utf8').split('\n').filter(Boolean).map(l => { let g; try { g = JSON.parse(l); } catch (e) { return null; } if (g.variant !== 'standard' || !g.clock || !HOW[g.status]) return null; const w = g.players.white.user?.name.toLowerCase() === n.toLowerCase(), a = w ? g.players.white : g.players.black, b = w ? g.players.black : g.players.white;
    return { id: g.id, tc: g.clock.increment ? `${g.clock.initial}+${g.clock.increment}` : String(g.clock.initial), cls: g.speed === 'ultraBullet' ? 'bullet' : g.speed === 'classical' ? 'rapid' : g.speed, end: g.lastMoveAt / 1000, c: w ? 'w' : 'b', r: a.rating, or: b.rating, s: g.winner ? +((g.winner === 'white') === w) : .5, how: HOW[g.status], san: g.moves.split(' '), clk: (g.clocks || []).map(x => x / 100), init: null }; }).filter(Boolean).sort((x, y) => x.end - y.end); }
