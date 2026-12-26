import { db } from "./db";
import { fetchHistory, historySymbol, istDate, type Bar } from "./brief/market";

/**
 * Rules-based Buy more / Hold / Sell signal per holding over a fixed horizon,
 * with a point-in-time backtest of the same rules on each holding's history.
 */

export type Signal = "BUY_MORE" | "HOLD" | "SELL";

/** Trading days each signal looks ahead. */
export const HORIZON_DAYS = 20;
/** Never suggest adding to a holding that's already this share of the portfolio. */
export const MAX_WEIGHT = 0.25;
const MIN_BARS = 252;

export type Factor = { label: string; points: number };

/** Outcomes over separate (non-overlapping) 20-day periods. `days` counts those periods. */
export type Stats = { days: number; positivePct: number; avgReturnPct: number; sdPct?: number };

export type SignalResult = {
  symbol: string;
  asOf: string;
  signal: Signal;
  score: number;
  factors: Factor[];
  indicators: {
    close: number;
    dma50: number;
    dma200: number;
    rsi14: number;
    sixMonthPct: number;
    fromHighPct: number;
  };
  backtest: {
    years: number;
    base: Stats;
    bySignal: Partial<Record<Signal, Stats>>;
    /** 2 = separate 20-day periods, current streak left out. Older cached results lack it. */
    method?: number;
    /** First day of the current run of this signal, which the backtest leaves out. */
    streakFrom?: string;
  };
  /** The series the rules ran on when the holding's own history is unreliable (e.g. an index for an ETF). */
  basedOn?: string;
};

const BACKTEST_METHOD = 2;
/** Separate past 20-day periods needed before a Buy or Sell signal is trusted. */
const MIN_EVIDENCE_PERIODS = 15;
/**
 * Cost of acting on a Sell and later buying back, in percent: brokerage, STT, stamp duty and the
 * bid-ask spread on both trades. Capital-gains tax isn't included, so a real Sell costs more.
 */
export const ROUND_TRIP_COST_PCT = 0.5;
/** How clear the edge must be: a t-statistic of 2 is roughly 95% confidence it isn't chance. */
const MIN_T = 2;

/** The signal shown to the user, after the evidence check and concentration cap. */
export type HoldingSignal = {
  signal: Signal;
  /** Why the rules' Buy/Sell was turned into Hold, if it was. */
  heldBack: string | null;
  result: SignalResult | null;
};

const LABEL: Record<Signal, string> = { BUY_MORE: "Buy more", HOLD: "Hold", SELL: "Sell" };

/**
 * A Buy or Sell is shown only if this holding's own history clearly backs it, measured on
 * separate 20-day periods and leaving out the current streak (which would grade itself):
 * - Buy more: returns after the signal beat returns after any day, with t ≥ 2.
 * - Sell: returns after the signal were below minus the round-trip cost, with t ≥ 2, so
 *   selling and buying back would have paid for itself.
 */
export function hasEvidence(result: SignalResult) {
  if (result.signal === "HOLD") return { ok: true, why: null };
  const s = result.backtest.bySignal[result.signal];
  const base = result.backtest.base;
  if (result.backtest.method !== BACKTEST_METHOD || base.sdPct == null) {
    return { ok: false, why: "Evidence needs recalculating" };
  }
  if (!s || s.sdPct == null || s.days < MIN_EVIDENCE_PERIODS) {
    return {
      ok: false,
      why: `Only ${s?.days ?? 0} separate past ${HORIZON_DAYS}-day periods with this signal (needs ${MIN_EVIDENCE_PERIODS}), too few to trust`,
    };
  }
  const t =
    result.signal === "BUY_MORE"
      ? (s.avgReturnPct - base.avgReturnPct) / Math.sqrt(s.sdPct ** 2 / s.days + base.sdPct ** 2 / base.days)
      : -(s.avgReturnPct + ROUND_TRIP_COST_PCT) / (s.sdPct / Math.sqrt(s.days));
  if (t >= MIN_T) return { ok: true, why: null };
  return {
    ok: false,
    why:
      result.signal === "BUY_MORE"
        ? `Rules say Buy more, but on this holding's history the edge over buying on any day was too small to rely on`
        : `Rules say Sell, but on this holding's history the drop after the signal wasn't reliably bigger than the ${ROUND_TRIP_COST_PCT}% cost of selling and buying back`,
  };
}

// ---------- indicators ----------

function sma(closes: number[], n: number) {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  let sum = 0;
  closes.forEach((c, i) => {
    sum += c;
    if (i >= n) sum -= closes[i - n];
    if (i >= n - 1) out[i] = sum / n;
  });
  return out;
}

/** Wilder's 14-day RSI. */
function rsi(closes: number[], n = 14) {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = Math.max(d, 0);
    const l = Math.max(-d, 0);
    if (i <= n) {
      gain += g / n;
      loss += l / n;
    } else {
      gain = (gain * (n - 1) + g) / n;
      loss = (loss * (n - 1) + l) / n;
    }
    if (i >= n) out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

function rollingMax(closes: number[], n: number) {
  return closes.map((_, i) => Math.max(...closes.slice(Math.max(0, i - n + 1), i + 1)));
}

// ---------- rules ----------

function scoreAt(
  i: number,
  closes: number[],
  d50: (number | null)[],
  d200: (number | null)[],
  r14: (number | null)[],
  high: number[],
) {
  const close = closes[i];
  const dma50 = d50[i]!;
  const dma200 = d200[i]!;
  const rsi14 = r14[i]!;
  const sixMonthPct = (close / closes[i - 126] - 1) * 100;
  const fromHighPct = (close / high[i] - 1) * 100;
  const uptrend = close > dma200;
  const factors: Factor[] = [];

  factors.push(uptrend ? { label: "Above its 200-day average", points: 1 } : { label: "Below its 200-day average", points: -1 });
  factors.push(
    dma50 > dma200
      ? { label: "50-day average above 200-day (uptrend)", points: 1 }
      : { label: "50-day average below 200-day (downtrend)", points: -1 },
  );
  factors.push({
    label: `${sixMonthPct >= 0 ? "Up" : "Down"} ${Math.abs(sixMonthPct).toFixed(1)}% over 6 months`,
    points: sixMonthPct > 0 ? 1 : -1,
  });
  if (rsi14 > 75) factors.push({ label: `RSI ${rsi14.toFixed(0)}: overheated`, points: -1 });
  else if (rsi14 < 30 && uptrend) factors.push({ label: `RSI ${rsi14.toFixed(0)}: oversold within an uptrend`, points: 1 });
  if (uptrend && fromHighPct <= -5 && fromHighPct >= -15) {
    factors.push({ label: `${Math.abs(fromHighPct).toFixed(1)}% below its 52-week high: a dip in an uptrend`, points: 1 });
  }

  const score = factors.reduce((s, f) => s + f.points, 0);
  const signal: Signal = score >= 3 ? "BUY_MORE" : score <= -2 ? "SELL" : "HOLD";
  return { signal, score, factors, indicators: { close, dma50, dma200, rsi14, sixMonthPct, fromHighPct } };
}

function stats(returns: number[]): Stats {
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance = returns.length > 1 ? returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1) : 0;
  return {
    days: returns.length,
    positivePct: (returns.filter((r) => r > 0).length / returns.length) * 100,
    avgReturnPct: mean * 100,
    sdPct: Math.sqrt(variance) * 100,
  };
}

/** Pure: computes today's signal and the backtest from daily bars. Null if history is too short. */
export function computeSignal(symbol: string, bars: Bar[], basedOn?: string): SignalResult | null {
  if (bars.length < MIN_BARS) return null;
  const closes = bars.map((b) => b.close);
  const d50 = sma(closes, 50);
  const d200 = sma(closes, 200);
  const r14 = rsi(closes);
  const high = rollingMax(closes, 252);
  const first = 199;
  const last = closes.length - 1;
  const now = scoreAt(last, closes, d50, d200, r14, high);
  const signals = closes.map((_, i) => (i >= first ? scoreAt(i, closes, d50, d200, r14, high).signal : null));

  // The current run of today's signal: its outcomes are still unfolding and would grade the
  // signal on itself, so no backtest period may overlap it.
  let streakStart = last;
  while (streakStart > first && signals[streakStart - 1] === now.signal) streakStart--;

  // Point-in-time backtest on separate 20-day periods: each day's signal uses only data up to
  // that day, and periods don't overlap, so one long move isn't counted twenty times.
  const all: number[] = [];
  const by: Record<Signal, number[]> = { BUY_MORE: [], HOLD: [], SELL: [] };
  for (let i = first; i + HORIZON_DAYS < streakStart; i += HORIZON_DAYS) {
    const fwd = closes[i + HORIZON_DAYS] / closes[i] - 1;
    all.push(fwd);
    by[signals[i]!].push(fwd);
  }

  return {
    symbol,
    asOf: bars[last].date,
    ...now,
    backtest: {
      years: Number(((closes.length - first) / 252).toFixed(1)),
      base: all.length ? stats(all) : { days: 0, positivePct: 0, avgReturnPct: 0, sdPct: 0 },
      bySignal: Object.fromEntries(
        (Object.keys(by) as Signal[]).filter((s) => by[s].length > 0).map((s) => [s, stats(by[s])]),
      ),
      method: BACKTEST_METHOD,
      streakFrom: bars[streakStart].date,
    },
    ...(basedOn ? { basedOn } : {}),
  };
}

// ---------- persistence + grading ----------

function logAndGrade(result: SignalResult, bars: Bar[]) {
  db.prepare(
    "INSERT OR IGNORE INTO signal_log (symbol, signal_date, signal, price) VALUES (?, ?, ?, ?)",
  ).run(result.symbol, result.asOf, result.signal, result.indicators.close);

  const open = db
    .prepare("SELECT signal_date FROM signal_log WHERE symbol = ? AND outcome_pct IS NULL")
    .all(result.symbol) as { signal_date: string }[];
  for (const { signal_date } of open) {
    const i = bars.findIndex((b) => b.date === signal_date);
    if (i === -1 || i + HORIZON_DAYS >= bars.length) continue;
    const outcome = (bars[i + HORIZON_DAYS].close / bars[i].close - 1) * 100;
    db.prepare("UPDATE signal_log SET outcome_pct = ? WHERE symbol = ? AND signal_date = ?").run(
      outcome,
      result.symbol,
      signal_date,
    );
  }
}

async function signalFor(symbol: string, today: string): Promise<SignalResult | null> {
  const cached = db.prepare("SELECT * FROM signals WHERE symbol = ?").get(symbol) as
    | { computed_date: string; data: string }
    | undefined;
  const fresh = cached?.computed_date === today ? (JSON.parse(cached.data) as SignalResult) : null;
  if (fresh?.backtest.method === BACKTEST_METHOD) return fresh;

  const source = historySymbol(symbol);
  const bars = await fetchHistory(source, "5y");
  const result = bars ? computeSignal(symbol, bars, source !== symbol ? source : undefined) : null;
  if (!result) return cached ? JSON.parse(cached.data) : null;

  db.prepare(
    `INSERT INTO signals (symbol, computed_date, data) VALUES (?, ?, ?)
     ON CONFLICT (symbol) DO UPDATE SET computed_date = excluded.computed_date, data = excluded.data`,
  ).run(symbol, today, JSON.stringify(result));
  logAndGrade(result, bars!);
  return result;
}

/** Signals for the given holdings, after the evidence check and concentration cap. Cached per day. */
export async function getSignals(holdings: { symbol: string; weight: number }[]) {
  const today = istDate(Date.now());
  const results = await Promise.all(holdings.map((h) => signalFor(h.symbol, today)));
  return new Map(
    holdings.map((h, i): [string, HoldingSignal] => {
      const result = results[i];
      if (!result) {
        return [h.symbol, { signal: "HOLD", heldBack: "Less than a year of price history", result: null }];
      }
      const evidence = hasEvidence(result);
      if (!evidence.ok) return [h.symbol, { signal: "HOLD", heldBack: evidence.why, result }];
      if (result.signal === "BUY_MORE" && h.weight > MAX_WEIGHT) {
        const pct = Math.round(h.weight * 100);
        return [h.symbol, { signal: "HOLD", heldBack: `Already ${pct}% of your portfolio (cap ${MAX_WEIGHT * 100}%)`, result }];
      }
      return [h.symbol, { signal: result.signal, heldBack: null, result }];
    }),
  );
}

export function signalLabel(signal: Signal) {
  return LABEL[signal];
}

/** How past live signals turned out: Buy more is right if the price rose, Sell if it fell. */
export function signalTrackRecord() {
  const rows = db
    .prepare("SELECT signal, outcome_pct FROM signal_log WHERE outcome_pct IS NOT NULL AND signal != 'HOLD'")
    .all() as { signal: Signal; outcome_pct: number }[];
  const hits = rows.filter((r) => (r.signal === "BUY_MORE" ? r.outcome_pct > 0 : r.outcome_pct < 0)).length;
  return { graded: rows.length, hits };
}
