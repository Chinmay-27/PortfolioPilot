import { fetchHistory, type Bar } from "../brief/market";

/**
 * What drives each holding: aligns daily returns with market, sector, commodity
 * and currency moves, picks the few factors that best explain them, and flags
 * the days the holding moved far more than its drivers explain.
 */

export const LOOKBACK = "3y";
const MAX_FACTORS = 3;
/** Minimum gain in adjusted R² for another factor to be worth adding. */
const MIN_R2_GAIN = 0.01;
/** A day is "unusual" when the unexplained move exceeds this many standard deviations. */
export const BIG_MOVE_Z = 2.5;

type FactorDef = { key: string; symbol: string; label: string; timing: "same" | "overnight" };

/**
 * Same-session factors trade during Indian hours (or overlap them). Overnight factors use the
 * previous foreign session, i.e. what had happened before India opened.
 */
const FACTORS: FactorDef[] = [
  { key: "nifty", symbol: "^NSEI", label: "Nifty 50", timing: "same" },
  { key: "metal", symbol: "^CNXMETAL", label: "Nifty Metal", timing: "same" },
  { key: "energy", symbol: "^CNXENERGY", label: "Nifty Energy", timing: "same" },
  { key: "pse", symbol: "^CNXPSE", label: "Nifty PSE (state-owned firms)", timing: "same" },
  { key: "vix", symbol: "^INDIAVIX", label: "India VIX", timing: "same" },
  { key: "usdInr", symbol: "INR=X", label: "USD/INR", timing: "same" },
  { key: "gold", symbol: "GC=F", label: "Gold ($)", timing: "same" },
  { key: "goldOn", symbol: "GC=F", label: "Gold ($), overnight", timing: "overnight" },
  { key: "silver", symbol: "SI=F", label: "Silver ($)", timing: "same" },
  { key: "silverOn", symbol: "SI=F", label: "Silver ($), overnight", timing: "overnight" },
  { key: "brent", symbol: "BZ=F", label: "Brent crude", timing: "same" },
  { key: "brentOn", symbol: "BZ=F", label: "Brent crude, overnight", timing: "overnight" },
  { key: "sp500On", symbol: "^GSPC", label: "S&P 500, overnight", timing: "overnight" },
];

export type FactorStat = { key: string; label: string; correlation: number; beta: number };

export type BigMove = {
  date: string;
  returnPct: number;
  /** What the drivers alone would have predicted. */
  explainedPct: number;
  residualPct: number;
  z: number;
  /** Returns over the following 1, 5 and 20 trading days, where available. */
  after: { d1: number | null; d5: number | null; d20: number | null };
};

export type DriverProfile = {
  symbol: string;
  days: number;
  from: string;
  to: string;
  stats: {
    totalReturnPct: number;
    cagrPct: number;
    annualVolPct: number;
    maxDrawdownPct: number;
    upDaysPct: number;
  };
  /** Every candidate factor on its own. */
  factors: FactorStat[];
  /** The selected multi-factor model. */
  model: { factors: { key: string; label: string; beta: number }[]; r2: number; residualVolPct: number };
  /** Share of daily variance not explained by the model: company-specific news and noise. */
  idiosyncraticPct: number;
  /** Measured stability: Nifty beta in the first vs second half of the period. */
  niftyBetaHalves: [number, number] | null;
  bigMoves: BigMove[];
};

// ---------- small numeric helpers ----------

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function corr(x: number[], y: number[]) {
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
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

function slope(x: number[], y: number[]) {
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
  }
  return sxx ? sxy / sxx : 0;
}

/** Ordinary least squares with an intercept, solved by Gaussian elimination. */
function ols(columns: number[][], y: number[]) {
  const n = y.length;
  const X = y.map((_, i) => [1, ...columns.map((c) => c[i])]);
  const k = X[0].length;
  const A = Array.from({ length: k }, (_, r) => Array.from({ length: k + 1 }, (_, c) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += X[i][r] * (c < k ? X[i][c] : y[i]);
    return s;
  }));
  for (let col = 0; col < k; col++) {
    let pivot = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    if (Math.abs(A[col][col]) < 1e-12) return null;
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      for (let c = col; c <= k; c++) A[r][c] -= f * A[col][c];
    }
  }
  const coef = A.map((row, i) => row[k] / A[i][i]);
  const fitted = X.map((row) => row.reduce((s, v, j) => s + v * coef[j], 0));
  const my = mean(y);
  const ssTot = y.reduce((s, v) => s + (v - my) ** 2, 0);
  const ssRes = y.reduce((s, v, i) => s + (v - fitted[i]) ** 2, 0);
  const r2 = ssTot ? 1 - ssRes / ssTot : 0;
  const adjR2 = 1 - ((1 - r2) * (n - 1)) / (n - k);
  return { coef, fitted, r2, adjR2 };
}

// ---------- alignment ----------

/** Close on the last bar dated on/before (or strictly before) a date. */
function closeAsOf(bars: Bar[], date: string, strict: boolean) {
  let lo = 0;
  let hi = bars.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (strict ? bars[mid].date < date : bars[mid].date <= date) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found === -1 ? null : bars[found].close;
}

/** Factor % return over an Indian trading day (prevDate → date), with the right timing. */
function factorReturn(bars: Bar[], prevDate: string, date: string, timing: FactorDef["timing"]) {
  const strict = timing === "overnight";
  const a = closeAsOf(bars, prevDate, strict);
  const b = closeAsOf(bars, date, strict);
  return a && b ? (b / a - 1) * 100 : null;
}

// ---------- analysis ----------

export async function loadFactorHistory() {
  const unique = [...new Set(FACTORS.map((f) => f.symbol))];
  const histories = await Promise.all(unique.map((s) => fetchHistory(s, LOOKBACK)));
  return new Map(unique.map((s, i) => [s, histories[i] ?? []]));
}

export function analyseHolding(symbol: string, bars: Bar[], factorBars: Map<string, Bar[]>): DriverProfile | null {
  if (bars.length < 120) return null;

  // Daily returns of the holding, with each factor's return over the same Indian day.
  const dates: string[] = [];
  const y: number[] = [];
  const cols: Record<string, number[]> = Object.fromEntries(FACTORS.map((f) => [f.key, []]));
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1].date;
    const date = bars[i].date;
    const fr = FACTORS.map((f) => factorReturn(factorBars.get(f.symbol) ?? [], prev, date, f.timing));
    if (fr.some((v) => v === null)) continue;
    dates.push(date);
    y.push((bars[i].close / bars[i - 1].close - 1) * 100);
    FACTORS.forEach((f, j) => cols[f.key].push(fr[j]!));
  }
  if (y.length < 100) return null;

  const factors = FACTORS.map((f) => ({
    key: f.key,
    label: f.label,
    correlation: corr(cols[f.key], y),
    beta: slope(cols[f.key], y),
  })).sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

  // Forward selection: add the factor that most improves adjusted R², up to MAX_FACTORS.
  const chosen: string[] = [];
  let best = { adjR2: 0, r2: 0, coef: [mean(y)], fitted: y.map(() => mean(y)) };
  while (chosen.length < MAX_FACTORS) {
    let next: { key: string; fit: NonNullable<ReturnType<typeof ols>> } | null = null;
    for (const f of FACTORS) {
      if (chosen.includes(f.key)) continue;
      const fit = ols([...chosen, f.key].map((k) => cols[k]), y);
      if (fit && (!next || fit.adjR2 > next.fit.adjR2)) next = { key: f.key, fit };
    }
    if (!next || next.fit.adjR2 - best.adjR2 < MIN_R2_GAIN) break;
    chosen.push(next.key);
    best = next.fit;
  }

  const residuals = y.map((v, i) => v - best.fitted[i]);
  const residSd = Math.sqrt(mean(residuals.map((r) => r * r)));
  const closeByDate = new Map(bars.map((b, i) => [b.date, i]));
  const forward = (date: string, n: number) => {
    const i = closeByDate.get(date)!;
    return i + n < bars.length ? (bars[i + n].close / bars[i].close - 1) * 100 : null;
  };

  const bigMoves: BigMove[] = residuals
    .map((r, i) => ({ i, z: r / residSd }))
    .filter((d) => Math.abs(d.z) >= BIG_MOVE_Z)
    .map(({ i, z }) => ({
      date: dates[i],
      returnPct: y[i],
      explainedPct: best.fitted[i],
      residualPct: residuals[i],
      z,
      after: { d1: forward(dates[i], 1), d5: forward(dates[i], 5), d20: forward(dates[i], 20) },
    }));

  // Overall statistics on the price series itself.
  const first = bars[0].close;
  const last = bars.at(-1)!.close;
  const years = bars.length / 252;
  let peak = first;
  let maxDd = 0;
  for (const b of bars) {
    peak = Math.max(peak, b.close);
    maxDd = Math.min(maxDd, b.close / peak - 1);
  }
  const sd = Math.sqrt(mean(y.map((v) => (v - mean(y)) ** 2)));
  const half = Math.floor(y.length / 2);

  return {
    symbol,
    days: y.length,
    from: dates[0],
    to: dates.at(-1)!,
    stats: {
      totalReturnPct: (last / first - 1) * 100,
      cagrPct: (Math.pow(last / first, 1 / years) - 1) * 100,
      annualVolPct: sd * Math.sqrt(252),
      maxDrawdownPct: maxDd * 100,
      upDaysPct: (y.filter((v) => v > 0).length / y.length) * 100,
    },
    factors,
    model: {
      factors: chosen.map((k, j) => ({ key: k, label: FACTORS.find((f) => f.key === k)!.label, beta: best.coef[j + 1] })),
      r2: best.r2,
      residualVolPct: residSd,
    },
    idiosyncraticPct: (1 - best.r2) * 100,
    niftyBetaHalves: [slope(cols.nifty.slice(0, half), y.slice(0, half)), slope(cols.nifty.slice(half), y.slice(half))],
    bigMoves,
  };
}
