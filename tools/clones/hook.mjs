import { registerHooks } from 'node:module';
registerHooks({ load(u, c, n) { return u.includes('/hypechess/site/') && u.endsWith('.js') ? n(u, { ...c, format: 'module' }) : n(u, c); } });
globalThis.localStorage ??= { getItem: () => null, setItem() {} }; globalThis.addEventListener ??= () => {};
