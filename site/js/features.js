// Hypechess — feature switches (AGPL-3.0-or-later)
// Paused features stay in the code; flip a switch to bring one back.
export const F = {
  lichessLogin: false, // sign in / link with Lichess
  email: false,        // email on sign-up, change email, forgot password
  ratings: false,      // player ratings, rating changes, leaderboards, bot rating numbers
  lichessImport: false, // import Lichess PGN files for analysis
};
// Pages that are hidden for now. Their links are removed and their addresses send you home.
export const HIDDEN = ['play/replay', 'puzzles/storm', 'puzzles/streak', 'train/recap', 'train/won', 'train/mates', 'train/speedrun', 'train/daily', 'analysis/insights', 'analysis/openings', 'playbook', 'players', 'forgot', 'reset'];
export const isHidden = path => HIDDEN.some(p => path === p || path.startsWith(p + '/'));
