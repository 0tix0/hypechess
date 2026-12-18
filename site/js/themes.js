// hypechess — board and piece theme lists (AGPL-3.0-or-later)
export const BOARDS = [["walnut", "Walnut"], ["wood4", "Wood"], ["brown", "Classic brown"], ["green", "Tournament green"]];
export const PIECES = [["cburnett", "Classic"], ["merida", "Merida"], ["chessnut", "Chessnut"]];
// older choices that are no longer offered fall back to the defaults
export const fixPiece = v => PIECES.some(p => p[0] === v) ? v : 'cburnett';
export const fixBoard = v => BOARDS.some(b => b[0] === v) ? v : 'walnut';
