// hypechess — shared derived state (AGPL-3.0-or-later)
import { S, view } from './data.js';
import { analyseAll } from './chesslib.js';
import { basic, engine } from './stats.js';
import { coreStats } from './core.js';
import { loadOpenings } from './openingbook.js';
import { bus, h } from './util.js';

let ver = 0; bus.on('data', () => ver++); bus.on('filter', () => ver++); bus.on('evals', () => ver++);
const memo = { pairs: null, pv: -1, basic: null, bv: -1, eng: null, ev: -1, core: null, cv: -1 };

export async function pairs(onProgress) {
  if (memo.pv === ver && memo.pairs) return memo.pairs;
  const v = ver; const p = await analyseAll(view(), S.evals, onProgress);
  if (v === ver) { memo.pairs = p; memo.pv = v; }
  return p;
}
export function basicStats() { if (memo.bv !== ver) { memo.basic = basic(view()); memo.bv = ver; } return memo.basic; }
export async function engineStats(onProgress) { if (memo.ev !== ver) { const p = await pairs(onProgress); memo.eng = engine(p); memo.ev = ver; } return memo.eng; }
export async function core(onProgress) {
  if (memo.cv === ver && memo.core) return memo.core;
  const v = ver; const p = analysedCount() ? await pairs(onProgress) : []; const op = await loadOpenings();
  const c = coreStats(view(), p, S.evals, op);
  if (v === ver) { memo.core = c; memo.cv = v; }
  return c;
}
export const analysedCount = () => view().filter(g => S.evals.has(g.id)).length;

export function progressLine() {
  const el = h('div', { class: 'progress', style: 'visibility:hidden' }, h('div', { class: 'bar' }, h('i')), h('span'));
  el.set = (done, total, text) => { el.style.visibility = 'visible'; el.querySelector('i').style.width = total ? (100 * done / total).toFixed(1) + '%' : '0'; el.querySelector('span').textContent = text || (total ? `${done}/${total}` : ''); };
  return el;
}
export function empty(msg, ...extra) { return h('div', { class: 'box empty' }, h('p', null, msg), ...extra); }
