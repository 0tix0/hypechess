// Hypechess — the computer of the modes thinks here, away from the page (AGPL-3.0-or-later)
import { Brain, decide, chooseCard } from './varbot.js';
const brain = new Brain(); onmessage = e => { const { id, kind, g, o } = e.data; try { postMessage({ id, r: kind === 'card' ? chooseCard(brain, g, o.t, o.ids, o) : decide(brain, g, o) }); } catch (x) { postMessage({ id, r: null, err: String(x && x.stack || x) }); } };
