// Hypechess — the computer of the modes thinks here, away from the page (AGPL-3.0-or-later)
import { Brain, decide } from './varbot.js';
const brain = new Brain(); onmessage = e => { const { id, g, o } = e.data; try { postMessage({ id, r: decide(brain, g, o) }); } catch (x) { postMessage({ id, r: null, err: String(x && x.stack || x) }); } };
