// hypechess — database schema, applied by the Worker itself (idempotent) (AGPL-3.0-or-later)
export const SCHEMA_VERSION = 15;
const SQL = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, name_lc TEXT NOT NULL UNIQUE,
     email TEXT, email_lc TEXT UNIQUE, pw TEXT, salt_c TEXT, lichess_id TEXT UNIQUE, chesscom TEXT, role TEXT NOT NULL DEFAULT 'user',
     flair TEXT, marked INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, ua TEXT, ip TEXT)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS ratings (user_id INTEGER NOT NULL, pool TEXT NOT NULL, r REAL NOT NULL, rd REAL NOT NULL, vol REAL NOT NULL,
     games INTEGER NOT NULL DEFAULT 0, last_at INTEGER, peak REAL, PRIMARY KEY (user_id, pool))`,
  `CREATE INDEX IF NOT EXISTS ratings_board ON ratings(pool, r DESC)`,
  `CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, pool TEXT NOT NULL, tc INTEGER NOT NULL, colour TEXT NOT NULL,
     bot_r INTEGER NOT NULL, seed INTEGER NOT NULL, moves TEXT, clocks TEXT, thinks TEXT, result TEXT, reason TEXT, rated INTEGER NOT NULL,
     r_before REAL, r_after REAL, created_at INTEGER NOT NULL, ended_at INTEGER, verified INTEGER NOT NULL DEFAULT 0, void INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS games_user ON games(user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS games_day ON games(created_at)`,
  `CREATE TABLE IF NOT EXISTS activity (user_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (user_id, day))`,
  `CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, target_id INTEGER NOT NULL, game_id TEXT, kind TEXT NOT NULL,
     score REAL, source TEXT NOT NULL, detail TEXT, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS reports_open ON reports(status, score DESC)`,
  `CREATE TABLE IF NOT EXISTS mod_actions (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER NOT NULL, target_id INTEGER, action TEXT NOT NULL,
     reason TEXT, before TEXT, after TEXT, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, target_id INTEGER NOT NULL, actor_id INTEGER NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS auth_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, kind TEXT NOT NULL, ip TEXT, at INTEGER NOT NULL)`,
];
// v2: bans (account and network), announcements, maintenance switch
const V2 = [
  `ALTER TABLE users ADD COLUMN banned_until INTEGER`,
  `ALTER TABLE users ADD COLUMN ban_reason TEXT`,
  `CREATE TABLE IF NOT EXISTS ip_bans (prefix TEXT PRIMARY KEY, reason TEXT, until INTEGER, at INTEGER NOT NULL)`,
  `ALTER TABLE users ADD COLUMN last_seen INTEGER`,
  `ALTER TABLE mod_actions ADD COLUMN undone INTEGER NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS live_games (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, pool TEXT NOT NULL, tc INTEGER NOT NULL, bot_r INTEGER NOT NULL, rated INTEGER NOT NULL, started_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS flairs (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `ALTER TABLE users ADD COLUMN bio TEXT`,
  `ALTER TABLE users ADD COLUMN country TEXT`,
  `ALTER TABLE users ADD COLUMN avatar_v INTEGER`,
  `CREATE TABLE IF NOT EXISTS avatars (user_id INTEGER PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS puzzle_ratings (user_id INTEGER PRIMARY KEY, r REAL NOT NULL, rd REAL NOT NULL, vol REAL NOT NULL, n INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, updated_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS puzzle_log (user_id INTEGER NOT NULL, pid TEXT NOT NULL, win INTEGER NOT NULL, r_after REAL, at INTEGER NOT NULL, PRIMARY KEY (user_id, pid))`,
  `ALTER TABLE puzzle_log ADD COLUMN themes TEXT`,
  `CREATE TABLE IF NOT EXISTS puzzle_best (user_id INTEGER NOT NULL, mode TEXT NOT NULL, score INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, mode))`,
  `CREATE TABLE IF NOT EXISTS site_text (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pvp_games (id TEXT PRIMARY KEY, white_id INTEGER NOT NULL, black_id INTEGER NOT NULL, tc INTEGER NOT NULL, moves TEXT, clocks TEXT, result TEXT, reason TEXT, created_at INTEGER NOT NULL, ended_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS pvp_white ON pvp_games(white_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS pvp_black ON pvp_games(black_id, created_at DESC)`,
  `ALTER TABLE pvp_games ADD COLUMN chat TEXT`,
  `ALTER TABLE users ADD COLUMN guest INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS users_guest ON users(guest, last_seen)`,
  `CREATE TABLE IF NOT EXISTS reset_tokens (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS saves (user_id INTEGER NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, k))`,
  `CREATE TABLE IF NOT EXISTS recovery (user_id INTEGER PRIMARY KEY, hash TEXT NOT NULL, at INTEGER NOT NULL)`,
  `ALTER TABLE users ADD COLUMN card TEXT`,
  `CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, text TEXT NOT NULL, contact TEXT, page TEXT, name TEXT, seen INTEGER NOT NULL DEFAULT 0)`, // written to the owner by visitors
  `CREATE TABLE IF NOT EXISTS daily (day INTEGER PRIMARY KEY, r0 INTEGER NOT NULL DEFAULT 0, r1 INTEGER NOT NULL DEFAULT 0, r2 INTEGER NOT NULL DEFAULT 0, r3 INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS fridays (day TEXT PRIMARY KEY, top TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL)`, // the first three of every Traitor Friday
];
let ready = null;
export function ensureSchema(db) {
  return ready || (ready = (async () => {
    try { const r = await db.prepare(`SELECT v FROM meta WHERE k = 'schema'`).first(); if (r && +r.v >= SCHEMA_VERSION) return; } catch (e) {}
    await db.batch(SQL.map(s => db.prepare(s)));
    for (const q of V2) { try { await db.prepare(q).run(); } catch (e) { /* already applied */ } }
    await db.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('schema', ?)`).bind(String(SCHEMA_VERSION)).run();
  })().catch(e => { ready = null; throw e; }));
}
