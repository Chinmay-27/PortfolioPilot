import { db } from "../db";
import type { BriefAnalysis } from "./analysis";
import { fetchHistory, historySymbol, istDate, type Bar, type MarketData, type Reading } from "./market";
import type { Headline } from "./news";
import type { MarketEvent } from "../events";
import type { HoldingSignal } from "../signals";
import type { Mood, Verdict } from "./verdict";

/** Nifty must close more than this far from the previous close to count as "up" or "down". */
export const FLAT_BAND_PCT = 0.25;

export type BriefData = {
  analysis: BriefAnalysis;
  readings: Reading[];
  missing: string[];
  headlines: Headline[];
  /** Rules signals per holding at generation time (absent on briefs made before signals existed). */
  signals?: Record<string, HoldingSignal>;
  /** Events in the following week, as known when the brief was made. */
  events?: MarketEvent[];
  /** When holdings were last synced from the broker, and the latest sync error, if any. */
  holdingsAsOf?: number | null;
  holdingsError?: string | null;
  costUsd: number | null;
};

export type HoldingOutcome = {
  symbol: string;
  weight: number;
  predictedPct: number | null;
  predictedRange: { low: number; high: number } | null;
  outlook: "up" | "flat" | "down" | null;
  actualPct: number | null;
  outlookHit: boolean | null;
  inRange: boolean | null;
};

export type Outcome =
  | { closed: true }
  | {
      closed: false;
      prevClose: number;
      open: number | null;
      close: number;
      changePct: number;
      openGapPct: number | null;
      direction: "up" | "flat" | "down";
      /** Did the mood call get the direction right? Null when there was no verdict. */
      moodHit: boolean | null;
      openInExpectedRange: boolean | null;
      closeInVixRange: boolean | null;
      /** Per-holding grading (absent on briefs graded before it existed). */
      holdings?: HoldingOutcome[];
      portfolio?: { estPct: number | null; actualPct: number | null };
    };

export type Brief = {
  date: string;
  createdAt: number;
  data: BriefData;
  verdict: Verdict | null;
  verdictError: string | null;
  outcome: Outcome | null;
  /** A regeneration after the open. Shown on the page; never graded. */
  update: BriefUpdate | null;
};

export type BriefUpdate = Pick<Brief, "createdAt" | "data" | "verdict" | "verdictError">;

type BriefRow = {
  brief_date: string;
  created_at: number;
  data: string;
  verdict: string | null;
  verdict_error: string | null;
  outcome: string | null;
  update_created_at: number | null;
  update_data: string | null;
  update_verdict: string | null;
  update_verdict_error: string | null;
};

function fromRow(r: BriefRow): Brief {
  return {
    date: r.brief_date,
    createdAt: r.created_at,
    data: JSON.parse(r.data),
    verdict: r.verdict ? JSON.parse(r.verdict) : null,
    verdictError: r.verdict_error,
    outcome: r.outcome ? JSON.parse(r.outcome) : null,
    update:
      r.update_created_at !== null && r.update_data !== null
        ? {
            createdAt: r.update_created_at,
            data: JSON.parse(r.update_data),
            verdict: r.update_verdict ? JSON.parse(r.update_verdict) : null,
            verdictError: r.update_verdict_error,
          }
        : null,
  };
}

export function saveBrief(
  date: string,
  market: MarketData,
  analysis: BriefAnalysis,
  headlines: Headline[],
  signals: Map<string, HoldingSignal>,
  events: MarketEvent[],
  broker: { syncedAt: number | null; lastError: string | null } | null,
  result: { verdict: Verdict | null; error: string | null; costUsd: number | null },
) {
  const data: BriefData = {
    analysis,
    readings: Object.values(market.readings),
    missing: market.missing,
    headlines,
    signals: Object.fromEntries(signals),
    events,
    holdingsAsOf: broker?.syncedAt ?? null,
    holdingsError: broker?.lastError ?? null,
    costUsd: result.costUsd,
  };
  const values = [Date.now(), JSON.stringify(data), result.verdict ? JSON.stringify(result.verdict) : null, result.error];

  // A pre-market prediction is what gets graded, so a regeneration after the open is kept beside it.
  const existing = readBrief(date);
  if (existing && !existing.data.analysis.marketOpen && analysis.marketOpen) {
    db.prepare(
      `UPDATE briefs SET update_created_at = ?, update_data = ?, update_verdict = ?, update_verdict_error = ?
       WHERE brief_date = ?`,
    ).run(...values, date);
    return;
  }
  db.prepare(
    `INSERT INTO briefs (brief_date, created_at, data, verdict, verdict_error, outcome)
     VALUES (?, ?, ?, ?, ?, NULL)
     ON CONFLICT (brief_date) DO UPDATE SET
       created_at = excluded.created_at, data = excluded.data, verdict = excluded.verdict,
       verdict_error = excluded.verdict_error, outcome = NULL,
       update_created_at = NULL, update_data = NULL, update_verdict = NULL, update_verdict_error = NULL`,
  ).run(date, ...values);
}

/** Replaces only the verdict of a saved brief, e.g. after retrying a failed Claude call. */
export function saveVerdict(date: string, result: { verdict: Verdict | null; error: string | null; costUsd: number | null }) {
  db.prepare(
    `UPDATE briefs SET verdict = ?, verdict_error = ?, data = json_set(data, '$.costUsd', ?), outcome = NULL
     WHERE brief_date = ?`,
  ).run(result.verdict ? JSON.stringify(result.verdict) : null, result.error, result.costUsd, date);
}

export function readBrief(date: string) {
  const row = db.prepare("SELECT * FROM briefs WHERE brief_date = ?").get(date) as BriefRow | undefined;
  return row ? fromRow(row) : null;
}

export function readBriefList(limit = 60) {
  const rows = db
    .prepare("SELECT * FROM briefs ORDER BY brief_date DESC LIMIT ?")
    .all(limit) as BriefRow[];
  return rows.map(fromRow);
}

const EXPECTED_DIRECTION: Record<Mood, "up" | "flat" | "down"> = {
  bullish: "up",
  mildly_bullish: "up",
  neutral: "flat",
  mildly_bearish: "down",
  bearish: "down",
};

/** NSE closes at 15:30 IST; leave a margin for the final close to settle. */
function dayHasClosed(date: string, now: number) {
  const today = istDate(now);
  if (date < today) return true;
  if (date > today) return false;
  const hhmm = new Date(now).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false });
  return hhmm >= "15:45";
}

function direction(changePct: number) {
  return changePct > FLAT_BAND_PCT ? "up" : changePct < -FLAT_BAND_PCT ? "down" : "flat";
}

function dayMove(bars: Bar[] | null | undefined, date: string) {
  const i = bars?.findIndex((b) => b.date === date) ?? -1;
  return bars && i > 0 ? (bars[i].close / bars[i - 1].close - 1) * 100 : null;
}

/** How each holding actually moved against what the brief expected. */
async function gradeHoldings(brief: Brief, bars: Map<string, Bar[] | null>) {
  const calls = new Map(brief.verdict?.holdings.map((h) => [h.symbol, h]) ?? []);
  const holdings: HoldingOutcome[] = brief.data.analysis.portfolio.holdings.map((h) => {
    const actualPct = dayMove(bars.get(h.symbol), brief.date);
    const outlook = calls.get(h.symbol)?.outlook ?? null;
    const range = h.estRange ?? null;
    return {
      symbol: h.symbol,
      weight: h.weight,
      predictedPct: h.estPct,
      predictedRange: range,
      outlook,
      actualPct,
      outlookHit: outlook && actualPct !== null ? direction(actualPct) === outlook : null,
      inRange: range && actualPct !== null ? actualPct >= range.low && actualPct <= range.high : null,
    };
  });
  const known = holdings.filter((h) => h.actualPct !== null);
  const knownWeight = known.reduce((s, h) => s + h.weight, 0);
  const actualPct = knownWeight > 0 ? known.reduce((s, h) => s + h.weight * h.actualPct!, 0) / knownWeight : null;
  return { holdings, portfolio: { estPct: brief.data.analysis.portfolio.estPct, actualPct } };
}

/**
 * Grades every brief whose trading day has finished, plus older grades that predate
 * per-holding scoring. Returns the briefs it graded.
 */
export async function scorePendingBriefs(now = Date.now()) {
  const pending = (
    db
      .prepare(
        `SELECT * FROM briefs WHERE outcome IS NULL
           OR (json_extract(outcome, '$.closed') = 0 AND json_extract(outcome, '$.holdings') IS NULL)`,
      )
      .all() as BriefRow[]
  )
    .map(fromRow)
    .filter((b) => dayHasClosed(b.date, now));
  if (pending.length === 0) return [];

  const bars = await fetchHistory("^NSEI", "3mo");
  if (!bars?.length) return [];

  const symbols = [...new Set(pending.flatMap((b) => b.data.analysis.portfolio.holdings.map((h) => h.symbol)))];
  const holdingBars = new Map(
    await Promise.all(symbols.map(async (s) => [s, await fetchHistory(historySymbol(s), "3mo")] as const)),
  );

  const graded: string[] = [];
  for (const brief of pending) {
    const i = bars.findIndex((b) => b.date === brief.date);
    let outcome: Outcome | null = null;

    if (i > 0) {
      const { open, close } = bars[i];
      const prevClose = bars[i - 1].close;
      const changePct = (close / prevClose - 1) * 100;
      const openGapPct = open !== null ? (open / prevClose - 1) * 100 : null;
      const actual = direction(changePct);
      const v = brief.verdict;
      const range = brief.data.analysis.nifty.range;
      outcome = {
        closed: false,
        prevClose,
        open,
        close,
        changePct,
        openGapPct,
        direction: actual,
        moodHit: v ? EXPECTED_DIRECTION[v.mood] === actual : null,
        openInExpectedRange:
          v && openGapPct !== null
            ? openGapPct >= v.expectedOpenPct.low && openGapPct <= v.expectedOpenPct.high
            : null,
        closeInVixRange: range ? close >= range.low && close <= range.high : null,
        ...(await gradeHoldings(brief, holdingBars)),
      };
    } else if (i === -1 && bars.some((b) => b.date > brief.date)) {
      // Later sessions exist but none on this date: a weekend or market holiday.
      outcome = { closed: true };
    }

    if (outcome) {
      db.prepare("UPDATE briefs SET outcome = ? WHERE brief_date = ?").run(JSON.stringify(outcome), brief.date);
      graded.push(brief.date);
    }
  }
  return graded;
}

function rate<T>(items: T[], pick: (t: T) => boolean | null | undefined) {
  const known = items.map(pick).filter((x): x is boolean => x !== null && x !== undefined);
  return { n: known.length, rate: known.length ? known.filter(Boolean).length / known.length : null };
}

function meanAbs(xs: number[]) {
  return xs.length ? xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length : null;
}

export function scorecard(briefs: Brief[]) {
  const graded = briefs.flatMap((b) =>
    b.outcome && !b.outcome.closed && b.outcome.moodHit !== null && !b.data.analysis.marketOpen ? [b.outcome] : [],
  );
  const hits = graded.filter((o) => o.moodHit).length;
  const ranged = graded.filter((o) => o.closeInVixRange !== null);
  return {
    graded: graded.length,
    hits,
    hitRate: graded.length ? hits / graded.length : null,
    rangeHitRate: ranged.length ? ranged.filter((o) => o.closeInVixRange).length / ranged.length : null,
  };
}

export type GapEstimator = "rule" | "fitted" | "gift" | "zero" | "used";

/** Everything the track record page shows, from every graded brief. */
export function trackRecord(briefs: Brief[]) {
  // Only predictions made before the open: a brief made after it has already seen the day.
  const days = briefs
    .filter((b) => b.outcome && !b.outcome.closed && !b.data.analysis.marketOpen)
    .map((b) => ({ brief: b, outcome: b.outcome as Extract<Outcome, { closed: false }> }));
  const withGap = days.filter((d) => d.outcome.openGapPct !== null);

  const errors = (pick: (d: (typeof withGap)[number]) => number | null | undefined) => {
    const pairs = withGap.flatMap((d) => {
      const est = pick(d);
      return est === null || est === undefined ? [] : [est - d.outcome.openGapPct!];
    });
    return { n: pairs.length, maePct: meanAbs(pairs) };
  };
  const gap: Record<GapEstimator, { n: number; maePct: number | null }> = {
    used: errors((d) => d.brief.data.analysis.nifty.gapPct),
    rule: errors((d) => d.brief.data.analysis.nifty.gapEstimates?.rule ?? (d.brief.data.analysis.nifty.gapSource ? null : d.brief.data.analysis.nifty.gapPct)),
    fitted: errors((d) => d.brief.data.analysis.nifty.gapEstimates?.fitted),
    gift: errors((d) => d.brief.data.analysis.nifty.gapEstimates?.gift),
    zero: errors(() => 0),
  };

  const holdingRows = days.flatMap((d) => d.outcome.holdings ?? []);
  const portfolioMisses = days.flatMap((d) =>
    d.outcome.portfolio?.estPct != null && d.outcome.portfolio.actualPct != null
      ? [d.outcome.portfolio.estPct - d.outcome.portfolio.actualPct]
      : [],
  );

  const bySymbol = new Map<string, HoldingOutcome[]>();
  for (const h of holdingRows) bySymbol.set(h.symbol, [...(bySymbol.get(h.symbol) ?? []), h]);

  return {
    days: days.map((d) => d.brief),
    mood: rate(days, (d) => d.outcome.moodHit),
    openInRange: rate(days, (d) => d.outcome.openInExpectedRange),
    closeInRange: rate(days, (d) => d.outcome.closeInVixRange),
    gap,
    holdings: {
      outlook: rate(holdingRows, (h) => h.outlookHit),
      inRange: rate(holdingRows, (h) => h.inRange),
      bySymbol: [...bySymbol].map(([symbol, rows]) => ({
        symbol,
        outlook: rate(rows, (h) => h.outlookHit),
        maePct: meanAbs(rows.flatMap((h) => (h.predictedPct !== null && h.actualPct !== null ? [h.predictedPct - h.actualPct] : []))),
      })),
    },
    portfolio: { n: portfolioMisses.length, maePct: meanAbs(portfolioMisses) },
  };
}
