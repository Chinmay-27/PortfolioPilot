import crypto from "node:crypto";
import { db } from "./db";

/**
 * Read-only Groww Trade API client: only the holdings endpoint is used.
 * Docs: https://groww.in/trade-api/docs/curl
 */

const BASE = "https://api.groww.in";
const BROKER = "GROWW";
/** Holdings only change when you trade, so don't hit the API on every page view. */
const SYNC_TTL_MS = 5 * 60_000;

export const GROWW_APPROVE_URL = "https://groww.in/trade-api/api-keys";

export type BrokerHolding = {
  symbol: string;
  tradingSymbol: string;
  isin: string | null;
  quantity: number;
  avgPrice: number;
};

export type BrokerState = {
  syncedAt: number | null;
  lastError: string | null;
};

type StateRow = {
  token: string | null;
  token_expires_at: number | null;
  attempted_at: number | null;
  synced_at: number | null;
  last_error: string | null;
};

type GrowwHolding = {
  isin: string;
  trading_symbol: string;
  quantity: number;
  average_price: number;
  tradable_exchanges?: string[];
};

export function growwConfigured() {
  return Boolean(process.env.GROWW_API_KEY && process.env.GROWW_API_SECRET);
}

function readState(): StateRow | undefined {
  return db.prepare("SELECT * FROM broker_state WHERE broker = ?").get(BROKER) as StateRow | undefined;
}

function updateState(fields: Partial<StateRow>) {
  db.prepare("INSERT OR IGNORE INTO broker_state (broker) VALUES (?)").run(BROKER);
  for (const [column, value] of Object.entries(fields)) {
    db.prepare(`UPDATE broker_state SET ${column} = ? WHERE broker = ?`).run(value ?? null, BROKER);
  }
}

/** API key + secret flow. Fails until API access has been approved for the day on Groww. */
async function createToken() {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const checksum = crypto
    .createHash("sha256")
    .update(process.env.GROWW_API_SECRET! + timestamp)
    .digest("hex");

  const res = await fetch(`${BASE}/v1/token/api/access`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.GROWW_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ key_type: "approval", checksum, timestamp }),
    signal: AbortSignal.timeout(10_000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.token) {
    const reason = json?.error?.message ?? `HTTP ${res.status}`;
    throw new Error(`Groww login failed (${reason}). Approve today's API access on Groww, then refresh.`);
  }

  // Expiry is IST wall-clock time, e.g. "2026-12-08T06:00:00".
  const parsed = Date.parse(`${json.expiry}+05:30`);
  const expiresAt = Number.isFinite(parsed) ? parsed : Date.now() + 6 * 3_600_000;
  updateState({ token: json.token, token_expires_at: expiresAt });
  return json.token as string;
}

async function getToken() {
  const state = readState();
  if (state?.token && (state.token_expires_at ?? 0) > Date.now() + 60_000) return state.token;
  return createToken();
}

async function growwGet<T>(path: string): Promise<T> {
  const request = (token: string) =>
    fetch(`${BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "X-API-VERSION": "1.0" },
      signal: AbortSignal.timeout(10_000),
    });

  let res = await request(await getToken());
  if (res.status === 401 || res.status === 403) res = await request(await createToken());

  const json = await res.json().catch(() => null);
  if (!res.ok || json?.status !== "SUCCESS") {
    throw new Error(`Groww API error: ${json?.error?.message ?? `HTTP ${res.status}`}`);
  }
  return json.payload as T;
}

function toYahooSymbol(h: GrowwHolding) {
  const nse = !h.tradable_exchanges?.length || h.tradable_exchanges.includes("NSE");
  return h.trading_symbol + (nse ? ".NS" : ".BO");
}

/**
 * Pulls holdings from Groww into the local snapshot, at most every few minutes
 * unless forced. Errors are recorded rather than thrown so the last snapshot keeps working.
 */
export async function syncGroww({ force = false } = {}) {
  if (!growwConfigured()) return;
  // Throttle on attempts, not successes: a failed login shouldn't be retried on every
  // page view, since the token endpoint is capped at 150 calls a day.
  const state = readState();
  if (!force && state?.attempted_at && Date.now() - state.attempted_at < SYNC_TTL_MS) return;
  updateState({ attempted_at: Date.now() });

  try {
    const { holdings } = await growwGet<{ holdings: GrowwHolding[] }>("/v1/holdings/user");
    const insert = db.prepare(
      `INSERT INTO broker_holdings (symbol, broker, trading_symbol, isin, quantity, avg_price)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    db.exec("BEGIN");
    try {
      db.prepare("DELETE FROM broker_holdings WHERE broker = ?").run(BROKER);
      for (const h of holdings.filter((h) => h.quantity > 0)) {
        insert.run(toYahooSymbol(h), BROKER, h.trading_symbol, h.isin ?? null, h.quantity, h.average_price);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    updateState({ synced_at: Date.now(), last_error: null });
  } catch (e) {
    updateState({ last_error: e instanceof Error ? e.message : String(e) });
  }
}

export function readBrokerHoldings(): BrokerHolding[] {
  const rows = db
    .prepare("SELECT * FROM broker_holdings WHERE broker = ? ORDER BY symbol")
    .all(BROKER) as { symbol: string; trading_symbol: string; isin: string | null; quantity: number; avg_price: number }[];
  return rows.map((r) => ({
    symbol: r.symbol,
    tradingSymbol: r.trading_symbol,
    isin: r.isin,
    quantity: r.quantity,
    avgPrice: r.avg_price,
  }));
}

/** Null when Groww isn't configured. */
export function readBrokerState(): BrokerState | null {
  if (!growwConfigured()) return null;
  const s = readState();
  return { syncedAt: s?.synced_at ?? null, lastError: s?.last_error ?? null };
}
