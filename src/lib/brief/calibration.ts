import { db } from "../db";
import { fetchHistory, fetchIntraday, istDate, priceAt, type Bar, type Tick } from "./market";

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
   * Expected Nifty gap = factor × average(US cue, Asia's opening gap), where the US cue is the
   * last cash session plus S&P futures since its close (news after the close, e.g. a Fed decision).
   */
  factor: number;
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
};

export type MetalModels = { gold: MetalModel; silver: MetalModel };

const DEFAULT_GAP: GapModel = {
  factor: DEFAULT_GAP_FACTOR, fitted: false, days: 0, from: null, to: null,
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
  const [[nifty, spx, ...asia], futures] = await Promise.all([
    Promise.all(["^NSEI", "^GSPC", "^N225", "^HSI", "^KS11"].map((s) => fetchHistory(s, "2y"))),
    fetchIntraday("ES=F", "730d", "60m"),
  ]);
  if (!nifty || !spx || !futures?.length || asia.some((a) => !a)) return null;
  const asiaIndex = asia.map((bars) => new Map(bars!.map((b, i) => [b.date, i])));

  const rows: { date: string; gap: number; cue: number }[] = [];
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
    rows.push({ date, gap: (open / nifty[i - 1].close - 1) * 100, cue: (us + mean(gaps)) / 2 });
  }
  if (rows.length < 120) return null;

  const maeFor = (factor: number) => mean(rows.map((r) => Math.abs(factor * r.cue - r.gap)));
  // Minimise the average miss rather than squared error, so a few huge gaps don't dominate.
  let factor = 0;
  let best = Infinity;
  for (let f = 0; f <= 1.0001; f += 0.01) {
    const m = maeFor(f);
    if (m < best) [factor, best] = [Number(f.toFixed(2)), m];
  }
  const moved = rows.filter((r) => r.cue !== 0 && r.gap !== 0);

  return {
    factor,
    fitted: true,
    days: rows.length,
    from: rows[0].date,
    to: rows.at(-1)!.date,
    maePct: best,
    zeroMaePct: maeFor(0),
    oldRuleMaePct: maeFor(DEFAULT_GAP_FACTOR),
    directionHitPct: (moved.filter((r) => Math.sign(r.cue) === Math.sign(r.gap)).length / moved.length) * 100,
  };
}

export function getGapModel() {
  // v2: the US cue includes futures since the US close.
  return cached("gapModel:v2", fitGapModel, DEFAULT_GAP);
}

/** S&P 500 futures now against the US cash close of `usSessionDate`: how US markets took news after the close. */
export async function futuresSinceUsClose(usSessionDate: string | undefined) {
  if (!usSessionDate) return null;
  const ticks = await fetchIntraday("ES=F", "5d", "15m");
  if (!ticks?.length) return null;
  const atClose = knownAt(ticks, usCloseMs(usSessionDate), 15 * 60_000);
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
    const atClose = priceAt(metal, utcMs(prev.date, 10, 0));
    const atBrief = priceAt(metal, utcMs(day.date, 2, 50));
    if (atClose === null || atBrief === null) continue;
    x.push((atBrief / atClose - 1) * 100);
    y.push((day.close / prev.close - 1) * 100);
  }
  if (x.length < 25) return null;
  const { slope, correlation } = slopeAndCorr(x, y);
  return { beta: Math.max(0, Math.min(1.2, slope)), fitted: true, days: x.length, correlation };
}

export async function getMetalModels(): Promise<MetalModels> {
  const [gold, silver] = await Promise.all([
    cached("metal:gold", () => fitMetal("GC=F", "GOLDBEES.NS"), DEFAULT_METAL),
    cached("metal:silver", () => fitMetal("SI=F", "SILVERBEES.NS"), DEFAULT_METAL),
  ]);
  return { gold, silver };
}

// ---------- Overnight metal moves for today's brief ----------

export type OvernightMoves = { goldInrPct: number | null; silverInrPct: number | null; since: number };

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
  return { goldInrPct: inRupees(move(gold)), silverInrPct: inRupees(move(silver)), since: lastIndianClose };
}
