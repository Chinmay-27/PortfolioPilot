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

  -- One pre-market brief per IST date; regenerating replaces it.
  CREATE TABLE IF NOT EXISTS briefs (
    brief_date    TEXT PRIMARY KEY,           -- YYYY-MM-DD (IST)
    created_at    INTEGER NOT NULL,           -- epoch ms
    data          TEXT NOT NULL,              -- JSON: computed analysis, market readings, headlines
    verdict       TEXT,                       -- JSON from Claude, NULL if that step failed
    verdict_error TEXT,
    outcome       TEXT                        -- JSON: how the day actually went, once it has closed
  );
`;

function open() {
  mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA);
  return db;
}

// Reuse one connection across hot reloads in development.
const globalForDb = globalThis as unknown as { portfolioDb?: DatabaseSync };
export const db = globalForDb.portfolioDb ?? open();
if (process.env.NODE_ENV !== "production") globalForDb.portfolioDb = db;
