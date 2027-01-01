// hypechess — sounds (AGPL-3.0-or-later). The files are Lichess's standard set, used with permission: sound/standard/PERMISSION.md
import { prefs } from './util.js';

const FILE = { move: 'Move', capture: 'Capture', low: 'LowTime', error: 'Error', start: 'GenericNotify', win: 'Victory', loss: 'Defeat', draw: 'Draw', yes: 'Confirmation', no: 'Error' };
const buffers = {};
let ctx = null;

function init() {
  if (ctx) return;
  try { ctx = new AudioContext({ latencyHint: 'interactive' }); } catch (e) { return; }
  for (const f of new Set(Object.values(FILE))) fetch(`/sound/standard/${f}.mp3`).then(r => (r.ok ? r.arrayBuffer() : Promise.reject())).then(b => ctx.decodeAudioData(b)).then(b => { buffers[f] = b; }).catch(() => {});
}
const wake = () => { init(); if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); };
// browsers allow sound only after the first click or key
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'keydown']) addEventListener(ev, wake, { passive: true, capture: true });

export function play(name) {
  const volume = prefs.get('volume', 70) / 100, b = buffers[FILE[name]];
  if (!ctx || !b || !(volume > 0)) return;
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  gain.gain.value = volume; src.buffer = b; src.connect(gain).connect(ctx.destination); src.start();
}
// mv: a chess.js move, or its notation
export const moveSound = mv => play((typeof mv === 'string' ? mv : mv.san || '').includes('x') ? 'capture' : 'move');
