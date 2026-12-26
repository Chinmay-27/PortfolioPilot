import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "portfolio.db");

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS transactions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol     TEXT    NOT NULL,              -- Yahoo symbol, e.g. RELIANCE.NS / TCS.BO
    type       TEXT    NOT NULL CHECK (type IN ('BUY', 'SELL')),
    trade_date TEXT    NOT NULL,              -- YYYY-MM-DD
    quantity   REAL    NOT NULL CHECK (quantity > 0),
    price      REAL    NOT NULL CHECK (price >= 0),
    fees       REAL    NOT NULL DEFAULT 0 CHECK (fees >= 0),
    notes      TEXT,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_transactions_symbol ON transactions (symbol);

  CREATE TABLE IF NOT EXISTS dividends (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol     TEXT    NOT NULL,
    pay_date   TEXT    NOT NULL,              -- YYYY-MM-DD
    amount     REAL    NOT NULL CHECK (amount > 0),  -- total amount credited
    notes      TEXT,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_dividends_symbol ON dividends (symbol);

  CREATE TABLE IF NOT EXISTS quotes (
    symbol      TEXT PRIMARY KEY,
    name        TEXT,
    price       REAL NOT NULL,
    prev_close  REAL,
    currency    TEXT,
    market_time INTEGER,                      -- epoch ms of the last trade
    fetched_at  INTEGER NOT NULL              -- epoch ms
  );

  -- Latest holdings snapshot pulled from a broker API (read-only).
  CREATE TABLE IF NOT EXISTS broker_holdings (
    symbol         TEXT PRIMARY KEY,          -- Yahoo symbol
    broker         TEXT NOT NULL,             -- e.g. GROWW
    trading_symbol TEXT NOT NULL,
    isin           TEXT,
    quantity       REAL NOT NULL,
    avg_price      REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS broker_state (
    broker           TEXT PRIMARY KEY,
    token            TEXT,
    token_expires_at INTEGER,                 -- epoch ms
    attempted_at     INTEGER,                 -- epoch ms of last sync attempt
    synced_at        INTEGER,                 -- epoch ms of last successful sync
    last_error       TEXT                     -- set when the latest sync failed
  );

  -- Latest rules-based signal per holding, recomputed once per IST date.
  CREATE TABLE IF NOT EXISTS signals (
    symbol        TEXT PRIMARY KEY,
    computed_date TEXT NOT NULL,              -- YYYY-MM-DD (IST)
    data          TEXT NOT NULL               -- JSON SignalResult
  );

  -- Every signal as first issued each day, graded once its horizon has passed.
  CREATE TABLE IF NOT EXISTS signal_log (
    symbol      TEXT NOT NULL,
    signal_date TEXT NOT NULL,                -- date of the bar the signal was computed on
    signal      TEXT NOT NULL,
    price       REAL NOT NULL,
    outcome_pct REAL,                         -- return over the horizon, once known
    PRIMARY KEY (symbol, signal_date)
  );

  -- What drives each holding (factor sensitivities, unusual days), recomputed once per IST date.
  CREATE TABLE IF NOT EXISTS driver_profiles (
    symbol        TEXT PRIMARY KEY,
    computed_date TEXT NOT NULL,
    data          TEXT NOT NULL               -- JSON StoredProfile
  );

  -- Why a holding moved unusually on a given day, researched once via web search.
  CREATE TABLE IF NOT EXISTS move_research (
    symbol        TEXT NOT NULL,
    move_date     TEXT NOT NULL,
    cause         TEXT NOT NULL,              -- see CAUSES in insights/research.ts
    summary       TEXT NOT NULL,
    confidence    TEXT NOT NULL,              -- high | medium | low | none
    sources       TEXT NOT NULL,              -- JSON array of URLs
    researched_at INTEGER NOT NULL,
    PRIMARY KEY (symbol, move_date)
  );

  -- Scheduled events that can move prices: auto-found via web search, or added by hand.
  CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    event_date  TEXT    NOT NULL,             -- YYYY-MM-DD (IST)
    time_ist    TEXT,                         -- HH:MM, if known
    title       TEXT    NOT NULL,
    category    TEXT    NOT NULL,
    affects     TEXT    NOT NULL,             -- JSON array: holding symbols and/or MARKET, GOLD, SILVER
    importance  TEXT    NOT NULL,             -- high | medium | low
    why         TEXT,
    source_url  TEXT,
    confirmed   INTEGER NOT NULL DEFAULT 0,   -- 1 = officially announced date
    origin      TEXT    NOT NULL,             -- auto | manual
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_date ON events (event_date);

  CREATE TABLE IF NOT EXISTS events_refresh (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    attempted_at INTEGER,
    refreshed_at INTEGER,
    last_error   TEXT,
    cost_usd     REAL
  );

  -- One brief per IST date. Regenerating before the open replaces it; after the open, the
  -- pre-market prediction is kept for grading and the new one is stored as the day's update.
  CREATE TABLE IF NOT EXISTS briefs (
    brief_date    TEXT PRIMARY KEY,           -- YYYY-MM-DD (IST)
    created_at    INTEGER NOT NULL,           -- epoch ms
    data          TEXT NOT NULL,              -- JSON: computed analysis, market readings, headlines
    verdict       TEXT,                       -- JSON from Claude, NULL if that step failed
    verdict_error TEXT,
    outcome       TEXT,                       -- JSON: how the day actually went, once it has closed
    update_created_at    INTEGER,             -- same four fields for the latest after-open regeneration
    update_data          TEXT,
    update_verdict       TEXT,
    update_verdict_error TEXT
  );

  -- Models fitted on market history (gap factor, metal ETF sensitivity), refitted periodically.
  CREATE TABLE IF NOT EXISTS model_cache (
    key           TEXT PRIMARY KEY,
    computed_date TEXT NOT NULL,              -- YYYY-MM-DD (IST)
    data          TEXT NOT NULL               -- JSON
  );

  -- Target allocation per asset bucket, in percent of the portfolio.
  CREATE TABLE IF NOT EXISTS targets (
    bucket TEXT PRIMARY KEY,
    pct    REAL NOT NULL CHECK (pct >= 0 AND pct <= 100)
  );
`;

function open() {
  mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  // Wait for another writer (the sqlite3 CLI, a build) instead of failing at once with SQLITE_BUSY.
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  // Columns added after a table was first created.
  const addColumn = (table: string, column: string, type: string) => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!columns.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  };
  addColumn("briefs", "update_created_at", "INTEGER");
  addColumn("briefs", "update_data", "TEXT");
  addColumn("briefs", "update_verdict", "TEXT");
  addColumn("briefs", "update_verdict_error", "TEXT");
  return db;
}

// One connection per process: the production build bundles this module more than once (API routes
// and pages get separate copies), and development reloads it on every change.
const globalForDb = globalThis as unknown as { portfolioDb?: DatabaseSync };
export const db = globalForDb.portfolioDb ?? open();
globalForDb.portfolioDb = db;
