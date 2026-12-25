// Hypechess — an ordinary human-like player of any rating: the move engine without anyone's habits (AGPL-3.0-or-later)
import { ClonePlayer6 } from './clone6.js';
import { careFor } from './persona6.js';
const STYLE = 24;
const persona = (rating, cls) => ({ name: '', cls, tc: '30', rating, site: 0, resign: 0, W: { z: Array(STYLE).fill(0), s: 1, care: careFor(rating, cls), loose: .9 }, tilt: Array.from({ length: 12 }, () => [0, 0, 0]), pre: Array(12).fill(0), real: Array(12).fill(.26),
  book: { tree: {}, habits: { tri: {}, bi: {}, uni: {} }, seen: [], nu: [.4, .12, .04], alpha: 1, a: 0, b: 0, h: 90, m: 0 } });
export const plainPlayer = (rating, { base = 30, off = 0 } = {}) => new ClonePlayer6(persona(rating, base < 180 ? 'bullet' : base < 600 ? 'blitz' : 'rapid'), { base, off });
