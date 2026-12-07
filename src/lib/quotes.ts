import { db } from "./db";

export type Quote = {
  symbol: string;
  name: string | null;
  price: number;
  prevClose: number | null;
  currency: string | null;
  marketTime: number | null;
  fetchedAt: number;
  /** True when the live fetch failed and this is an older cached value. */
  stale: boolean;
};

type QuoteRow = {
  symbol: string;
  name: string | null;
  price: number;
  prev_close: number | null;
  currency: string | null;
  market_time: number | null;
  fetched_at: number;
};

const TTL_MS = 60_000;

function fromRow(row: QuoteRow, stale = false): Quote {
  return {
    symbol: row.symbol,
    name: row.name,
    price: row.price,
    prevClose: row.prev_close,
    currency: row.currency,
    marketTime: row.market_time,
    fetchedAt: row.fetched_at,
    stale,
  };
}

/** Fetches a live quote from Yahoo Finance. Returns null if the symbol is unknown or the request fails. */
async function fetchQuote(symbol: string): Promise<Quote | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const meta = json?.chart?.result?.[0]?.meta;
    if (!meta || typeof meta.regularMarketPrice !== "number") return null;

    const price: number = meta.regularMarketPrice;
    const prevClose: number | null =
      meta.chartPreviousClose ??
      meta.previousClose ??
      (typeof meta.fulldayChange === "number" ? price - meta.fulldayChange : null);

    return {
      symbol,
      name: meta.longName ?? meta.shortName ?? null,
      price,
      prevClose,
      currency: meta.currency ?? null,
      marketTime: typeof meta.regularMarketTime === "number" ? meta.regularMarketTime * 1000 : null,
      fetchedAt: Date.now(),
      stale: false,
    };
  } catch {
    return null;
  }
}

function saveQuote(q: Quote) {
  db.prepare(
    `INSERT INTO quotes (symbol, name, price, prev_close, currency, market_time, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (symbol) DO UPDATE SET
       name = excluded.name, price = excluded.price, prev_close = excluded.prev_close,
       currency = excluded.currency, market_time = excluded.market_time, fetched_at = excluded.fetched_at`,
  ).run(q.symbol, q.name, q.price, q.prevClose, q.currency, q.marketTime, q.fetchedAt);
}

export function getCachedQuotes(): Map<string, Quote> {
  const rows = db.prepare("SELECT * FROM quotes").all() as QuoteRow[];
  return new Map(rows.map((r) => [r.symbol, fromRow(r)]));
}

/**
 * Returns quotes for the given symbols, refetching any older than one minute
 * (or all of them when `force` is set). Falls back to cached prices on failure.
 */
export async function getQuotes(symbols: string[], { force = false } = {}) {
  const cached = getCachedQuotes();
  const now = Date.now();
  const result = new Map<string, Quote>();

  const toFetch = symbols.filter((s) => {
    const q = cached.get(s);
    if (!force && q && now - q.fetchedAt < TTL_MS) {
      result.set(s, q);
      return false;
    }
    return true;
  });

  const fetched = await Promise.all(toFetch.map(fetchQuote));
  toFetch.forEach((symbol, i) => {
    const live = fetched[i];
    if (live) {
      saveQuote(live);
      result.set(symbol, live);
    } else if (cached.has(symbol)) {
      result.set(symbol, { ...cached.get(symbol)!, stale: true });
    }
  });

  return result;
}

/** Looks up a symbol, using the cache when fresh. Returns null if Yahoo doesn't know it. */
export async function lookupSymbol(symbol: string) {
  return (await getQuotes([symbol])).get(symbol) ?? null;
}
