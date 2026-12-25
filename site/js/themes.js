// hypechess — board and piece theme lists (AGPL-3.0-or-later)
// A Hypechess board is a recipe, not a picture: a texture, its strength, two colours and, if wanted, a second pair to fade into (see skin.js).
//   t texture · k strength % · l/d light and dark squares · l2/d2 what they fade into · g fade: off, line, round, square · a angle of a line fade
const S = (name, t, k, l, d, g = 'off', l2 = l, d2 = d, a = 135) => ({ name, t, k, l, d, g, l2, d2, a });
export const SKINS = {
  // plain colours
  sky: S('Sky', 'none', 0, '#eef2f5', '#7ba0c4'),
  sand: S('Sand', 'none', 0, '#f4ead2', '#cda66d'),
  grey: S('Grey', 'none', 0, '#e3e3e1', '#94948f'),
  contrast: S('Contrast', 'none', 0, '#ffffff', '#6d6d6d'),
  rose: S('Rose', 'none', 0, '#f8e7e6', '#cf8a93'),
  coral: S('Coral', 'none', 0, '#fdeadd', '#dd8367'),
  lemon: S('Lemon', 'none', 0, '#fbf5d9', '#c9ad45'),
  mint: S('Mint', 'none', 0, '#eaf6ee', '#6fb494'),
  berry: S('Berry', 'none', 0, '#f3e4ec', '#9c5a83'),
  lilac: S('Lilac', 'none', 0, '#efeaf7', '#9a84c4'),
  // wood
  oak: S('Oak', 'wood', 90, '#ecd3a8', '#a9764a'),
  walnuts: S('Dark walnut', 'wood', 100, '#cfa67c', '#6b4530'),
  cherry: S('Cherry', 'wood', 95, '#eac19a', '#9c4f36'),
  ash: S('Ash', 'wood', 85, '#efe4d2', '#b39a7c'),
  // cloth, leather and paper
  linen: S('Linen', 'linen', 90, '#e9e3d6', '#7f8f7a'),
  denim: S('Denim', 'linen', 100, '#dde5ec', '#56728f'),
  saddle: S('Saddle', 'leather', 90, '#dccbb4', '#8a6148'),
  moss: S('Moss', 'paper', 70, '#ecebdc', '#6e9470'),
  kraft: S('Kraft', 'paper', 100, '#eddfc5', '#b28c60'),
  ink: S('Ink', 'paper', 110, '#f0eadc', '#8a97a8'),
  // stone and metal
  slate: S('Slate', 'stone', 100, '#dfe6ec', '#7092ac'),
  carrara: S('Carrara', 'marble', 120, '#efece6', '#8b9693'),
  emerald: S('Emerald', 'marble', 130, '#e6efe4', '#3f7f63'),
  terracotta: S('Terracotta', 'stone', 95, '#f0dcc6', '#b8694a'),
  steel: S('Steel', 'metal', 95, '#dcdfe3', '#77818d'),
  night: S('Night', 'stone', 90, '#9aa6b8', '#46536a', 'round', '#6f7c92', '#2c3547'),
  // colours that change across the board
  frost: S('Frost', 'ice', 100, '#e4f3f4', '#5b9fae', 'line', '#d5e6f2', '#4a7fa6', 160),
  glacier: S('Glacier', 'glass', 100, '#e6eef6', '#6fa3bf', 'line', '#dcdff2', '#6a74b4'),
  dusk: S('Dusk', 'stone', 80, '#f3ddcf', '#c07f6d', 'line', '#d9d3e8', '#69608f'),
  lagoon: S('Lagoon', 'stone', 75, '#e3f0e6', '#5fa08c', 'line', '#d8e6f0', '#3f7396', 180),
  ember: S('Ember', 'none', 0, '#fbe3c2', '#d2773f', 'line', '#f1c9b5', '#8f3a3a', 180),
  aurora: S('Aurora', 'none', 0, '#dff3e4', '#4a9d86', 'line', '#e3dcf4', '#5a55a0', 150),
};
const CLASSIC = [['brown', 'Classic'], ['green', 'Tournament'], ['walnut', 'Walnut'], ['wood4', 'Wood']], NAME = Object.fromEntries([...Object.entries(SKINS).map(([k, s]) => [k, s.name]), ...CLASSIC]);
export const boardTitle = k => NAME[k] || 'Your board';
// how they are shown in Settings
export const SHELVES = [['Plain', ['brown', 'green', 'sky', 'sand', 'grey', 'contrast']], ['Bright', ['rose', 'coral', 'lemon', 'mint', 'berry', 'lilac']], ['Wood', ['oak', 'walnuts', 'cherry', 'ash', 'wood4', 'walnut']], ['Cloth and paper', ['linen', 'denim', 'saddle', 'moss', 'kraft', 'ink']], ['Stone and metal', ['slate', 'carrara', 'emerald', 'terracotta', 'steel', 'night']], ['Two tones', ['frost', 'glacier', 'dusk', 'lagoon', 'ember', 'aurora']]];
export const PIECES = [['cburnett', 'Classic'], ['hype', 'Hypechess'], ['merida', 'Merida'], ['chessnut', 'Chessnut'], ['celtic', 'Celtic'], ['fantasy', 'Fantasy'], ['mpchess', 'Bold'], ['papercut', 'Papercut'], ['spatial', 'Spatial'], ['totoy', 'Line'], ['rhosgfx', 'Toy'], ['pixel', 'Pixel']];
// older choices that are no longer offered fall back to the defaults
export const fixPiece = v => (PIECES.some(p => p[0] === v) ? v : 'cburnett');
export const fixBoard = v => (v === 'custom' || NAME[v] ? v : 'brown');
export const BOARDS = SHELVES.flatMap(([, L]) => L.map(k => [k, NAME[k]]));
