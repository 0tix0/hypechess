// Hypechess — one short game for every mode, made for its film (AGPL-3.0-or-later)
export const LINES = {
  'traitor': ['e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5 e1g1 d7d6 c6d8', { spy: { w: 'b8' } }],
  'undercover-queen': ['e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1 f8c5 d2d3 e8g8 b1c3 c6a5 c4b5 f6g4 h2h3 f7f5 a2g8', { spy: { w: 'a2' } }],
  'secret-king': ['e2e4 e7e5 f1c4 g8f6 d2d3 b8c6 c1g5 h7h6 g5f6', { spy: { w: 'a1', b: 'g8' } }],
  'ghost': ['d2d4 d7d5 g1h3 g8f6 h3f4 g7g6 e2e3 f8g7 f4e6 e8g8 e6d8', { spy: { w: 'g1' } }],
  'bomb': ['e2e4 e7e5 g1f3 b8c6 f1c4 d7d5 e4d5 d8d5 b1c3 d5c4', { spy: { w: 'f1' } }],
};
