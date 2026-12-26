/** Pre-market data from Yahoo Finance: global cues, India indices, and macro. */

export const INSTRUMENTS = [
  { key: "nifty", symbol: "^NSEI", label: "Nifty 50", group: "India" },
  { key: "bankNifty", symbol: "^NSEBANK", label: "Bank Nifty", group: "India" },
  { key: "vix", symbol: "^INDIAVIX", label: "India VIX", group: "India" },
  { key: "sp500", symbol: "^GSPC", label: "S&P 500", group: "US" },
  { key: "nasdaq", symbol: "^IXIC", label: "Nasdaq", group: "US" },
  { key: "spFut", symbol: "ES=F", label: "S&P 500 futures", group: "US" },
  { key: "nikkei", symbol: "^N225", label: "Nikkei 225", group: "Asia" },
  { key: "hangSeng", symbol: "^HSI", label: "Hang Seng", group: "Asia" },
  { key: "kospi", symbol: "^KS11", label: "Kospi", group: "Asia" },
  { key: "usdInr", symbol: "INR=X", label: "USD/INR", group: "Macro" },
  { key: "brent", symbol: "BZ=F", label: "Brent crude", group: "Macro" },
  { key: "gold", symbol: "GC=F", label: "Gold ($/oz)", group: "Macro" },
  { key: "silver", symbol: "SI=F", label: "Silver ($/oz)", group: "Macro" },
  { key: "us10y", symbol: "^TNX", label: "US 10Y yield", group: "Macro" },
  { key: "dxy", symbol: "DX-Y.NYB", label: "Dollar index", group: "Macro" },
] as const;

export type InstrumentKey = (typeof INSTRUMENTS)[number]["key"];

/** Instruments that also need a year of daily closes for trend analysis. */
const HISTORY_KEYS: InstrumentKey[] = ["nifty", "gold", "silver", "usdInr"];

export type Reading = {
  key: InstrumentKey;
  label: string;
  group: string;
  price: number;
  prevClose: number;
  changePct: number;
  /** Open of the latest session, if Yahoo has it. */
  open: number | null;
  /** Epoch ms of the last trade. */
  asOf: number;
  /** IST calendar date of the last trade. */
  tradeDate: string;
  fiftyTwoWeekHigh: number | null;
};

export type Bar = { date: string; open: number | null; close: number };

export type MarketData = {
  readings: Partial<Record<InstrumentKey, Reading>>;
  history: Partial<Record<InstrumentKey, Bar[]>>;
  /** Labels of instruments that couldn't be fetched. */
  missing: string[];
};

type ChartResult = {
  meta: Record<string, unknown> & {
    regularMarketPrice?: number;
    chartPreviousClose?: number;
    regularMarketTime?: number;
    fiftyTwoWeekHigh?: number;
    exchangeTimezoneName?: string;
  };
  timestamp?: number[];
  indicators: { quote: { open: (number | null)[]; close: (number | null)[] }[] };
};

export function istDate(ms: number) {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

async function fetchChart(symbol: string, range: string, interval = "1d"): Promise<ChartResult | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.chart?.result?.[0] ?? null;
  } catch {
    return null;
  }
}

/** Daily bars dated in the exchange's own timezone. */
function toBars(chart: ChartResult): Bar[] {
  const tz = chart.meta.exchangeTimezoneName ?? "UTC";
  const quote = chart.indicators.quote[0];
  const timestamps = chart.timestamp ?? [];
  return timestamps
    .map((t, i) => ({
      date: new Date(t * 1000).toLocaleDateString("en-CA", { timeZone: tz }),
      open: quote.open[i] ?? null,
      // Yahoo often leaves the latest daily bar's close empty; use the live price instead.
      close: quote.close[i] ?? (i === timestamps.length - 1 ? chart.meta.regularMarketPrice : null),
    }))
    .filter((b): b is Bar => typeof b.close === "number");
}

/**
 * Holdings whose Yahoo daily history is unreliable, mapped to a series that tracks the
 * same underlying. Used for history-based analysis only; live prices still use the holding.
 */
export const HISTORY_PROXIES: Record<string, { symbol: string; reason: string }> = {
  "TATSILV.NS": {
    symbol: "SILVERBEES.NS",
    reason: "Yahoo's Tata Silver ETF history is mostly stale, so Nippon's silver ETF (same domestic silver price) stands in",
  },
  "MID150BEES.NS": {
    symbol: "NIFTYMIDCAP150.NS",
    reason: "Yahoo has only a few weeks of usable history for this ETF, so the Nifty Midcap 150 index it tracks stands in",
  },
};

/**
 * The index each index ETF tracks. The ETF's estimate is the index's expected opening gap, so it
 * is graded against the index's official open (set by the pre-open auction) rather
 * than the ETF's own early trades, which a move in the first minutes would already include.
 */
export const ETF_INDEX: Record<string, string> = {
  "NIFTYBEES.NS": "^NSEI",
  "MID150BEES.NS": "NIFTYMIDCAP150.NS",
};

export function historySymbol(symbol: string) {
  return HISTORY_PROXIES[symbol]?.symbol ?? symbol;
}

export async function fetchHistory(symbol: string, range: string) {
  const chart = await fetchChart(symbol, range);
  return chart ? toBars(chart) : null;
}

export type Tick = { t: number; close: number };

/** Intraday closes (epoch ms), for measuring moves between specific times of day. */
export async function fetchIntraday(symbol: string, range = "5d", interval = "15m"): Promise<Tick[] | null> {
  const chart = await fetchChart(symbol, range, interval);
  if (!chart?.timestamp) return null;
  const closes = chart.indicators.quote[0].close;
  return chart.timestamp.flatMap((t, i) => (closes[i] == null ? [] : [{ t: t * 1000, close: closes[i]! }]));
}

/** The last price at or before a moment. */
export function priceAt(ticks: Tick[], ms: number) {
  return ticks.findLast((p) => p.t <= ms)?.close ?? null;
}

export async function collectMarket(): Promise<MarketData> {
  const data: MarketData = { readings: {}, history: {}, missing: [] };

  await Promise.all(
    INSTRUMENTS.map(async (inst) => {
      // range=1d gives the correct previous close; history comes from a separate 1y call.
      const [quote, history] = await Promise.all([
        fetchChart(inst.symbol, "1d"),
        HISTORY_KEYS.includes(inst.key) ? fetchChart(inst.symbol, "1y") : null,
      ]);
      const m = quote?.meta;
      if (!m || typeof m.regularMarketPrice !== "number" || typeof m.chartPreviousClose !== "number") {
        data.missing.push(inst.label);
        return;
      }
      const asOf = (m.regularMarketTime ?? 0) * 1000;
      data.readings[inst.key] = {
        key: inst.key,
        label: inst.label,
        group: inst.group,
        price: m.regularMarketPrice,
        prevClose: m.chartPreviousClose,
        changePct: (m.regularMarketPrice / m.chartPreviousClose - 1) * 100,
        open: quote.indicators.quote[0]?.open.findLast((o) => o !== null) ?? null,
        asOf,
        tradeDate: istDate(asOf),
        fiftyTwoWeekHigh: m.fiftyTwoWeekHigh ?? null,
      };
      if (history) data.history[inst.key] = toBars(history);
    }),
  );

  return data;
}
