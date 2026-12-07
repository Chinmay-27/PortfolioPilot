import { db } from "../db";
import type { BriefAnalysis } from "./analysis";
import { fetchHistory, istDate, type MarketData, type Reading } from "./market";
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
  costUsd: number | null;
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
    };

export type Brief = {
  date: string;
  createdAt: number;
  data: BriefData;
  verdict: Verdict | null;
  verdictError: string | null;
  outcome: Outcome | null;
};

type BriefRow = {
  brief_date: string;
  created_at: number;
  data: string;
  verdict: string | null;
  verdict_error: string | null;
  outcome: string | null;
};

function fromRow(r: BriefRow): Brief {
  return {
    date: r.brief_date,
    createdAt: r.created_at,
    data: JSON.parse(r.data),
    verdict: r.verdict ? JSON.parse(r.verdict) : null,
    verdictError: r.verdict_error,
    outcome: r.outcome ? JSON.parse(r.outcome) : null,
  };
}

export function saveBrief(
  date: string,
  market: MarketData,
  analysis: BriefAnalysis,
  headlines: Headline[],
  signals: Map<string, HoldingSignal>,
  events: MarketEvent[],
  result: { verdict: Verdict | null; error: string | null; costUsd: number | null },
) {
  const data: BriefData = {
    analysis,
    readings: Object.values(market.readings),
    missing: market.missing,
    headlines,
    signals: Object.fromEntries(signals),
    events,
    costUsd: result.costUsd,
  };
  db.prepare(
    `INSERT INTO briefs (brief_date, created_at, data, verdict, verdict_error, outcome)
     VALUES (?, ?, ?, ?, ?, NULL)
     ON CONFLICT (brief_date) DO UPDATE SET
       created_at = excluded.created_at, data = excluded.data, verdict = excluded.verdict,
       verdict_error = excluded.verdict_error, outcome = NULL`,
  ).run(
    date,
    Date.now(),
    JSON.stringify(data),
    result.verdict ? JSON.stringify(result.verdict) : null,
    result.error,
  );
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

/** Grades every brief whose trading day has finished. */
export async function scorePendingBriefs(now = Date.now()) {
  const pending = (
    db.prepare("SELECT * FROM briefs WHERE outcome IS NULL").all() as BriefRow[]
  )
    .map(fromRow)
    .filter((b) => dayHasClosed(b.date, now));
  if (pending.length === 0) return;

  const bars = await fetchHistory("^NSEI", "3mo");
  if (!bars?.length) return;

  for (const brief of pending) {
    const i = bars.findIndex((b) => b.date === brief.date);
    let outcome: Outcome | null = null;

    if (i > 0) {
      const { open, close } = bars[i];
      const prevClose = bars[i - 1].close;
      const changePct = (close / prevClose - 1) * 100;
      const openGapPct = open !== null ? (open / prevClose - 1) * 100 : null;
      const direction = changePct > FLAT_BAND_PCT ? "up" : changePct < -FLAT_BAND_PCT ? "down" : "flat";
      const v = brief.verdict;
      const range = brief.data.analysis.nifty.range;
      outcome = {
        closed: false,
        prevClose,
        open,
        close,
        changePct,
        openGapPct,
        direction,
        moodHit: v ? EXPECTED_DIRECTION[v.mood] === direction : null,
        openInExpectedRange:
          v && openGapPct !== null
            ? openGapPct >= v.expectedOpenPct.low && openGapPct <= v.expectedOpenPct.high
            : null,
        closeInVixRange: range ? close >= range.low && close <= range.high : null,
      };
    } else if (i === -1 && bars.some((b) => b.date > brief.date)) {
      // Later sessions exist but none on this date: a weekend or market holiday.
      outcome = { closed: true };
    }

    if (outcome) {
      db.prepare("UPDATE briefs SET outcome = ? WHERE brief_date = ?").run(JSON.stringify(outcome), brief.date);
    }
  }
}

export function scorecard(briefs: Brief[]) {
  const graded = briefs.flatMap((b) =>
    b.outcome && !b.outcome.closed && b.outcome.moodHit !== null ? [b.outcome] : [],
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
