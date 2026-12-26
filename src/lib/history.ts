import { fetchHistory, historySymbol, type Bar } from "./brief/market";

/**
 * How today's holdings would have moved over a past period, next to Nifty 50. It holds today's
 * quantities fixed (the app has no trade history), so it shows what the current portfolio did,
 * not your actual returns.
 */

export const TREND_RANGES = { "1M": "1mo", "3M": "3mo", "6M": "6mo", "1Y": "1y" } as const;
export type TrendRange = keyof typeof TREND_RANGES;

export type TrendPoint = {
  date: string;
  /** Today's holdings valued at that day's prices. */
  valueRs: number;
  /** Change since the first day, in percent. */
  portfolioPct: number;
  niftyPct: number | null;
};

const TTL_MS = 15 * 60_000;
const cache = globalThis as unknown as { trendBars?: Map<string, { at: number; bars: Bar[] | null }> };

/** Daily bars, cached briefly so moving between pages doesn't refetch every series. */
async function bars(symbol: string, range: string) {
  cache.trendBars ??= new Map();
  const key = `${symbol}:${range}`;
  const hit = cache.trendBars.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.bars;
  const fresh = await fetchHistory(symbol, range);
  if (fresh) cache.trendBars.set(key, { at: Date.now(), bars: fresh });
  return fresh ?? hit?.bars ?? null;
}

/** The close on each date, carrying the last known close over days a series has no bar. */
function closesOn(series: Bar[], dates: string[]) {
  const byDate = new Map(series.map((b) => [b.date, b.close]));
  let last = series[0]?.close ?? null;
  return dates.map((d) => (last = byDate.get(d) ?? last));
}

export async function getTrend(holdings: { symbol: string; quantity: number; price: number | null }[], range: TrendRange) {
  const yahooRange = TREND_RANGES[range];
  const priced = holdings.filter((h): h is typeof h & { price: number } => h.price !== null);
  const [nifty, ...series] = await Promise.all([
    bars("^NSEI", yahooRange),
    ...priced.map((h) => bars(historySymbol(h.symbol), yahooRange)),
  ]);
  if (!nifty?.length) return null;
  const dates = nifty.map((b) => b.date);

  // Each holding's path is scaled to end at its current value, so a stand-in series (an index
  // for an ETF, another fund for a stale one) contributes its moves, not its price level.
  const values = dates.map(() => 0);
  priced.forEach((h, i) => {
    const s = series[i];
    if (!s?.length) return;
    const closes = closesOn(s, dates);
    const anchor = s.at(-1)!.close;
    closes.forEach((c, j) => (values[j] += h.quantity * h.price * ((c ?? anchor) / anchor)));
  });
  if (!(values[0] > 0)) return null;

  const niftyStart = nifty[0].close;
  return dates.map<TrendPoint>((date, j) => ({
    date,
    valueRs: values[j],
    portfolioPct: (values[j] / values[0] - 1) * 100,
    niftyPct: (nifty[j].close / niftyStart - 1) * 100,
  }));
}
