import { db } from "../db";
import { fetchHistory, fetchIntraday, historySymbol, istDate, priceAt, type Bar, type Tick } from "./market";

/**
 * Fits the brief's rules on market history instead of guessing them, and caches
 * the result for a week. If a fit can't be made, the brief falls back to defaults.
 */

const REFIT_DAYS = 7;
const HOUR_MS = 3_600_000;

/** Used until a fit exists. */
export const DEFAULT_GAP_FACTOR = 0.5;

export type GapModel = {
  /**
   * Expected Nifty gap = factor × average(US cue, Asia's opening gap) − rupeeFactor × the rupee's
   * overnight fall against the dollar since the last Indian close. The US cue is the last cash
   * session plus S&P futures since its close (news after the close, e.g. a Fed decision).
   */
  factor: number;
  rupeeFactor: number;
  fitted: boolean;
  days: number;
  from: string | null;
  to: string | null;
  /** Average miss, in percentage points, of this factor, of always guessing 0, and of the old 0.5 rule. */
  maePct: number | null;
  zeroMaePct: number | null;
  oldRuleMaePct: number | null;
  directionHitPct: number | null;
};

export type MetalModel = {
  /** ETF close-to-close move per 1% move in the metal since the previous Indian close. */
  beta: number;
  fitted: boolean;
  days: number;
  correlation: number | null;
  /**
   * How far the ETF typically ends from beta × the overnight move (1 standard deviation, %).
   * Mostly the metal moving again during Indian hours, which the overnight move doesn't predict.
   */
  spreadPct?: number | null;
};

export type MetalModels = { gold: MetalModel; silver: MetalModel };

const DEFAULT_GAP: GapModel = {
  factor: DEFAULT_GAP_FACTOR, rupeeFactor: 0, fitted: false, days: 0, from: null, to: null,
  maePct: null, zeroMaePct: null, oldRuleMaePct: null, directionHitPct: null,
};
const DEFAULT_METAL: MetalModel = { beta: 1, fitted: false, days: 0, correlation: null };

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function slopeAndCorr(x: number[], y: number[]) {
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return { slope: sxx ? sxy / sxx : 0, correlation: sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0 };
}

function readCache<T>(key: string) {
  const row = db.prepare("SELECT * FROM model_cache WHERE key = ?").get(key) as
    | { computed_date: string; data: string }
    | undefined;
  return row ? { date: row.computed_date, data: JSON.parse(row.data) as T } : null;
}

function writeCache(key: string, data: unknown) {
  db.prepare(
    `INSERT INTO model_cache (key, computed_date, data) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET computed_date = excluded.computed_date, data = excluded.data`,
  ).run(key, istDate(Date.now()), JSON.stringify(data));
}

function daysSince(date: string) {
  return (Date.parse(istDate(Date.now())) - Date.parse(date)) / 86_400_000;
}

/** Recomputes at most once a week; keeps the last good fit if a refit fails. */
async function cached<T>(key: string, fit: () => Promise<T | null>, fallback: T): Promise<T> {
  const hit = readCache<T>(key);
  if (hit && daysSince(hit.date) < REFIT_DAYS) return hit.data;
  const fresh = await fit().catch(() => null);
  if (fresh) {
    writeCache(key, fresh);
    return fresh;
  }
  return hit?.data ?? fallback;
}

// ---------- Nifty opening gap ----------

function openGap(bars: Bar[], index: Map<string, number>, date: string) {
  const i = index.get(date);
  if (i === undefined || i < 1) return null;
  const open = bars[i].open;
  return open !== null ? (open / bars[i - 1].close - 1) * 100 : null;
}

/** 16:00 New York time on a US trading date, in epoch ms (20:00 UTC in daylight time, else 21:00). */
function usCloseMs(date: string) {
  const nyHour = new Date(utcMs(date, 20, 0)).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false });
  return utcMs(date, Number(nyHour) === 16 ? 20 : 21, 0);
}

/** Bars are stamped at their start, so the price known at a moment is the last bar that had ended by then. */
function knownAt(ticks: Tick[], ms: number, barMs: number) {
  return priceAt(ticks, ms - barMs);
}

async function fitGapModel(): Promise<GapModel | null> {
  const [[nifty, spx, ...asia], futures, usdInr] = await Promise.all([
    Promise.all(["^NSEI", "^GSPC", "^N225", "^HSI", "^KS11"].map((s) => fetchHistory(s, "2y"))),
    fetchIntraday("ES=F", "730d", "60m"),
    fetchIntraday("INR=X", "730d", "60m"),
  ]);
  if (!nifty || !spx || !futures?.length || !usdInr?.length || asia.some((a) => !a)) return null;
  const asiaIndex = asia.map((bars) => new Map(bars!.map((b, i) => [b.date, i])));

  const rows: { date: string; gap: number; cue: number; rupee: number }[] = [];
  for (let i = 1; i < nifty.length; i++) {
    const { date, open } = nifty[i];
    if (open === null) continue;
    // The last US session that finished before this Indian open, and after the previous Indian close.
    const j = spx.findLastIndex((b) => b.date < date);
    if (j < 1 || spx[j].date < nifty[i - 1].date) continue;
    const closeMs = usCloseMs(spx[j].date);
    if (closeMs - HOUR_MS < futures[0].t) continue;
    const futAtClose = knownAt(futures, closeMs, HOUR_MS);
    const futAtBrief = knownAt(futures, utcMs(date, 2, 50), HOUR_MS);
    if (futAtClose === null || futAtBrief === null) continue;
    const us = (spx[j].close / spx[j - 1].close - 1) * 100 + (futAtBrief / futAtClose - 1) * 100;
    const gaps = asia.flatMap((bars, k) => {
      const g = openGap(bars!, asiaIndex[k], date);
      return g === null ? [] : [g];
    });
    if (gaps.length === 0) continue;
    const prevCloseMs = utcMs(nifty[i - 1].date, 10, 0);
    if (prevCloseMs - HOUR_MS < usdInr[0].t) continue;
    const fxAtClose = knownAt(usdInr, prevCloseMs, HOUR_MS);
    const fxAtBrief = knownAt(usdInr, utcMs(date, 2, 50), HOUR_MS);
    if (fxAtClose === null || fxAtBrief === null) continue;
    rows.push({
      date,
      gap: (open / nifty[i - 1].close - 1) * 100,
      cue: (us + mean(gaps)) / 2,
      rupee: (fxAtBrief / fxAtClose - 1) * 100,
    });
  }
  if (rows.length < 120) return null;

  const predict = (r: (typeof rows)[number], factor: number, rupeeFactor: number) => factor * r.cue - rupeeFactor * r.rupee;
  const maeFor = (factor: number, rupeeFactor = 0) => mean(rows.map((r) => Math.abs(predict(r, factor, rupeeFactor) - r.gap)));
  // Minimise the average miss rather than squared error, so a few huge gaps don't dominate.
  let factor = 0;
  let rupeeFactor = 0;
  let best = Infinity;
  for (let f = 0; f <= 100; f++) {
    for (let m = 0; m <= 150; m++) {
      const e = maeFor(f / 100, m / 100);
      if (e < best) [factor, rupeeFactor, best] = [f / 100, m / 100, e];
    }
  }
  const moved = rows.filter((r) => predict(r, factor, rupeeFactor) !== 0 && r.gap !== 0);

  return {
    factor,
    rupeeFactor,
    fitted: true,
    days: rows.length,
    from: rows[0].date,
    to: rows.at(-1)!.date,
    maePct: best,
    zeroMaePct: maeFor(0),
    oldRuleMaePct: maeFor(DEFAULT_GAP_FACTOR),
    directionHitPct:
      (moved.filter((r) => Math.sign(predict(r, factor, rupeeFactor)) === Math.sign(r.gap)).length / moved.length) * 100,
  };
}

export function getGapModel() {
  // v3: the US cue includes futures since the US close, and the overnight rupee move is a term.
  return cached("gapModel:v3", fitGapModel, DEFAULT_GAP);
}

/**
 * S&P 500 futures now against the last US cash close: how US markets took news after the close.
 * `closeMs` is the S&P 500's last trade time, which also handles early closes (13:00 New York).
 */
export async function futuresSinceUsClose(closeMs: number | undefined) {
  if (!closeMs) return null;
  const ticks = await fetchIntraday("ES=F", "5d", "15m");
  if (!ticks?.length) return null;
  const atClose = knownAt(ticks, closeMs, 15 * 60_000);
  return atClose ? (ticks.at(-1)!.close / atClose - 1) * 100 : null;
}

// ---------- Gold and silver ETFs ----------

/** NSE closes at 15:30 IST (10:00 UTC); the brief runs around 08:20 IST (02:50 UTC). */
function utcMs(date: string, hours: number, minutes: number) {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d, hours, minutes);
}

async function fitMetal(metalSymbol: string, etfSymbol: string): Promise<MetalModel | null> {
  const [metal, etf] = await Promise.all([fetchIntraday(metalSymbol, "60d", "60m"), fetchHistory(etfSymbol, "3mo")]);
  if (!metal?.length || !etf) return null;

  const x: number[] = [];
  const y: number[] = [];
  for (let i = 1; i < etf.length; i++) {
    const prev = etf[i - 1];
    const day = etf[i];
    if (utcMs(prev.date, 0, 0) < metal[0].t) continue;
    const atClose = knownAt(metal, utcMs(prev.date, 10, 0), HOUR_MS);
    const atBrief = knownAt(metal, utcMs(day.date, 2, 50), HOUR_MS);
    if (atClose === null || atBrief === null) continue;
    x.push((atBrief / atClose - 1) * 100);
    y.push((day.close / prev.close - 1) * 100);
  }
  if (x.length < 25) return null;
  const { slope, correlation } = slopeAndCorr(x, y);
  const beta = Math.max(0, Math.min(1.2, slope));
  const spreadPct = Math.sqrt(mean(x.map((xi, i) => (y[i] - beta * xi) ** 2)));
  return { beta, fitted: true, days: x.length, correlation, spreadPct };
}

export async function getMetalModels(): Promise<MetalModels> {
  // v2: measured only from prices known by brief time, and with the typical spread.
  const [gold, silver] = await Promise.all([
    cached("metal:gold:v2", () => fitMetal("GC=F", "GOLDBEES.NS"), DEFAULT_METAL),
    cached("metal:silver:v2", () => fitMetal("SI=F", "SILVERBEES.NS"), DEFAULT_METAL),
  ]);
  return { gold, silver };
}

// ---------- Sensitivity to the rupee ----------

export type RupeeSensitivity = {
  /** % move per 1% rise in USD/INR (the rupee weakening). */
  beta: number;
  correlation: number;
  weeks: number;
};

/**
 * Weekly rather than daily moves: Yahoo's USD/INR closes at a different time of day than the
 * NSE, which hides most of the link day to day (a gold ETF shows ~0.0 daily vs ~0.5 weekly).
 * Every 5-day window is used, overlapping, because non-overlapping weeks give quite different
 * answers depending on the weekday they start on.
 */
async function fitRupee(symbol: string): Promise<RupeeSensitivity | null> {
  const [bars, usdInr] = await Promise.all([fetchHistory(historySymbol(symbol), "2y"), fetchHistory("INR=X", "2y")]);
  if (!bars || !usdInr) return null;
  const fx = new Map(usdInr.map((b) => [b.date, b.close]));
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 5; i < bars.length; i++) {
    const [from, to] = [bars[i - 5], bars[i]];
    const [fxFrom, fxTo] = [fx.get(from.date), fx.get(to.date)];
    if (!fxFrom || !fxTo) continue;
    x.push((fxTo / fxFrom - 1) * 100);
    y.push((to.close / from.close - 1) * 100);
  }
  if (x.length < 200) return null;
  const { slope, correlation } = slopeAndCorr(x, y);
  return { beta: slope, correlation, weeks: Math.round(x.length / 5) };
}

export async function getRupeeSensitivities(symbols: string[]) {
  const fits = await Promise.all(
    symbols.map((s) => cached<RupeeSensitivity | null>(`rupee:${s}`, () => fitRupee(s), null)),
  );
  return new Map(symbols.map((s, i) => [s, fits[i]]));
}

// ---------- Overnight metal moves for today's brief ----------

export type OvernightMoves = {
  goldInrPct: number | null;
  silverInrPct: number | null;
  /** USD/INR since the last Indian close: positive means the rupee weakened. */
  usdInrPct: number;
  since: number;
};

/** Gold and silver in rupees, measured from the last Indian close rather than the previous US settlement. */
export async function overnightMetalMoves(lastIndianClose: number): Promise<OvernightMoves | null> {
  const [gold, silver, usdInr] = await Promise.all(["GC=F", "SI=F", "INR=X"].map((s) => fetchIntraday(s)));
  if (!usdInr) return null;
  const move = (ticks: typeof gold) => {
    if (!ticks?.length) return null;
    const then = priceAt(ticks, lastIndianClose);
    const now = ticks.at(-1)!.close;
    return then ? (now / then - 1) * 100 : null;
  };
  const fx = move(usdInr);
  if (fx === null) return null;
  const inRupees = (pct: number | null) => (pct === null ? null : ((1 + pct / 100) * (1 + fx / 100) - 1) * 100);
  return { goldInrPct: inRupees(move(gold)), silverInrPct: inRupees(move(silver)), usdInrPct: fx, since: lastIndianClose };
}
