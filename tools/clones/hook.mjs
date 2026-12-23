import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
const chess = pathToFileURL('/home/claude/bench/node_modules/chess.js/dist/esm/chess.js').href;
registerHooks({ resolve(s, c, n) { return s.startsWith('https://cdn.jsdelivr.net/npm/chess.js') ? { url: chess, shortCircuit: true, format: 'module' } : n(s, c); },
 load(u, c, n) { return u.includes('/hypechess/site/js/') || u === chess ? n(u, { ...c, format: 'module' }) : n(u, c); } });
globalThis.performance ??= (await import('perf_hooks')).performance; globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener ??= () => {};
