// hypechess — board and piece theme lists (AGPL-3.0-or-later)
// A Hypechess board is a recipe, not a picture: a texture, its strength, two colours and, if wanted, a second pair to fade into (see skin.js).
//   t texture · k strength % · l/d light and dark squares · l2/d2 what they fade into · g fade: off, line, round, square · a angle of a line fade
const S = (name, t, k, l, d, g = 'off', l2 = l, d2 = d, a = 135) => ({ name, t, k, l, d, g, l2, d2, a });
export const SKINS = {
  slate: S('Slate', 'stone', 100, '#dfe6ec', '#7092ac'),
  frost: S('Frost', 'ice', 100, '#e4f3f4', '#5b9fae', 'line', '#d5e6f2', '#4a7fa6', 160),
  moss: S('Moss', 'paper', 70, '#ecebdc', '#6e9470'),
  oak: S('Oak', 'wood', 90, '#ecd3a8', '#a9764a'),
  walnuts: S('Dark walnut', 'wood', 100, '#cfa67c', '#6b4530'),
  carrara: S('Carrara', 'marble', 120, '#efece6', '#8b9693'),
  linen: S('Linen', 'linen', 90, '#e9e3d6', '#7f8f7a'),
  saddle: S('Saddle', 'leather', 90, '#dccbb4', '#8a6148'),
  steel: S('Steel', 'metal', 95, '#dcdfe3', '#77818d'),
  ink: S('Ink', 'paper', 110, '#f0eadc', '#8a97a8'),
  glacier: S('Glacier', 'glass', 100, '#e6eef6', '#6fa3bf', 'line', '#dcdff2', '#6a74b4'),
  dusk: S('Dusk', 'stone', 80, '#f3ddcf', '#c07f6d', 'line', '#d9d3e8', '#69608f'),
  lagoon: S('Lagoon', 'stone', 75, '#e3f0e6', '#5fa08c', 'line', '#d8e6f0', '#3f7396', 180),
  night: S('Night', 'stone', 90, '#9aa6b8', '#46536a', 'round', '#6f7c92', '#2c3547'),
};
const CLASSIC = [["walnut", "Walnut"], ["wood4", "Wood"], ["brown", "Classic"], ["green", "Tournament"]];
const ALL = [...Object.entries(SKINS).map(([k, s]) => [k, s.name]), ...CLASSIC], SHOWN = ['brown', 'green', 'slate', 'frost', 'moss', 'oak', 'walnuts', 'carrara', 'dusk', 'night'];
// a short list to pick from; the others still work for anyone who already uses them
export const BOARDS = SHOWN.map(k => ALL.find(b => b[0] === k));
export const PIECES = [["cburnett", "Classic"], ["hype", "Hypechess"], ["merida", "Merida"], ["chessnut", "Chessnut"]];
// older choices that are no longer offered fall back to the defaults
export const fixPiece = v => PIECES.some(p => p[0] === v) ? v : 'cburnett';
export const fixBoard = v => v === 'custom' || ALL.some(b => b[0] === v) ? v : 'brown';
