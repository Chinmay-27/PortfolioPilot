import { io } from "next/cache";
import { after } from "next/server";
import { getPortfolio, todayIso } from "../data";
import { analyse, type HoldingInput } from "./analysis";
import { futuresSinceUsClose, getGapModel, getMetalModels, overnightMetalMoves } from "./calibration";
import { readGiftNifty } from "./gift";
import { collectMarket, type MarketData } from "./market";
import { collectNews } from "./news";
import {
  CUES_READY_IST, madeBeforeCues, readBrief, readBriefList, saveBrief, saveVerdict, scorecard, scorePendingBriefs, trackRecord,
  type Brief,
} from "./store";
import { getVerdict, type Verdict } from "./verdict";
import { getSignals } from "../signals";
import { getDriverProfiles, niftyBeta } from "../insights";
import { readUpcomingEvents, refreshEvents } from "../events";
import { marketClosedReason } from "../calendar";

/** Events within this many days are given to Claude and shown in the brief. */
const BRIEF_EVENT_DAYS = 7;

/** NSE's opening time; a brief made after it is an update, not the day's prediction. */
const MARKET_OPEN_IST = "09:15";

/**
 * The brief job in progress. Kept on globalThis because the production build bundles this module
 * twice (API routes and pages/Server Actions get separate copies), and both must see one lock.
 */
const lock = globalThis as unknown as { briefInFlight?: Promise<unknown> | null };

/**
 * Runs brief work one job at a time. A run that outlasts the job script's timeout (e.g. the Mac
 * slept mid-run) keeps going, and a later run waits for it instead of starting a second Claude call.
 */
async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  while (lock.briefInFlight) await lock.briefInFlight.catch(() => {});
  const run = work();
  lock.briefInFlight = run;
  try {
    return await run;
  } finally {
    if (lock.briefInFlight === run) lock.briefInFlight = null;
  }
}

/** Collects data, computes the numbers, asks Claude Code for a verdict, and saves the brief. */
export function createBrief() {
  return exclusive(buildBrief);
}

async function buildBrief() {
  const today = todayIso();
  // Seconds per step, returned so the job log shows where a slow run spent its time.
  const timings: Record<string, number> = {};
  let lap = Date.now();
  const mark = (step: string) => {
    timings[step] = Math.round((Date.now() - lap) / 100) / 10;
    lap = Date.now();
  };
  const [portfolio, market, gapModel, metals] = await Promise.all([
    getPortfolio(),
    collectMarket(),
    getGapModel(),
    getMetalModels(),
  ]);
  const profiles = await getDriverProfiles(portfolio.holdings.map((h) => h.symbol));
  mark("data");
  if (!market.readings.nifty) {
    throw new Error("Couldn't fetch Nifty data from Yahoo Finance. Try again in a minute.");
  }

  const holdings: HoldingInput[] = portfolio.holdings.map((h) => ({
    symbol: h.symbol,
    name: h.name,
    value: h.value,
    weight: h.weight,
    avgCost: h.avgCost,
    price: h.price,
    dayChangePct: h.dayChangePct,
    niftyBeta: niftyBeta(profiles.get(h.symbol)),
    residualVolPct: profiles.get(h.symbol)?.model.residualVolPct ?? null,
  }));
  const [headlines, signals] = await Promise.all([collectNews(holdings), getSignals(holdings)]);
  // Event discovery is a web-search Claude run of several minutes, so it runs after the
  // response and the brief uses the list found last time. At most once a day.
  after(() => refreshEvents(holdings));
  const events = readUpcomingEvents(BRIEF_EVENT_DAYS, today);
  const inNews = new Set(headlines.flatMap((h) => h.symbols));
  for (const h of holdings) h.inNews = inNews.has(h.symbol);
  const nifty = market.readings.nifty;
  const [overnight, usFuturesSinceClosePct] = await Promise.all([
    overnightMetalMoves(nifty.asOf),
    // The S&P's last trade time, not its date: the US close falls on the next day in IST.
    futuresSinceUsClose(market.readings.sp500?.asOf),
  ]);
  const analysis = analyse(market, holdings, today, {
    gapModel,
    metals,
    overnight,
    gift: readGiftNifty(headlines, nifty.price),
    usFuturesSinceClosePct,
  });
  mark("news");

  let verdict: Verdict | null = null;
  let error: string | null = null;
  let costUsd: number | null = null;
  try {
    ({ verdict, costUsd } = await getVerdict(analysis, market, headlines, signals, events));
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  mark("verdict");

  saveBrief(today, market, analysis, headlines, signals, events, portfolio.broker, { verdict, error, costUsd });
  await scorePendingBriefs();
  return { date: today, verdictError: error, timings };
}

/**
 * Asks Claude again for a brief whose verdict failed, from the numbers and headlines saved
 * with it, so the verdict reflects the same pre-market data rather than a later refetch.
 */
export function retryVerdict(date = todayIso()) {
  return exclusive(() => redoVerdict(date));
}

async function redoVerdict(date: string) {
  const brief = readBrief(date);
  if (!brief) throw new Error(`No brief saved for ${date}.`);
  if (brief.verdict) return { date, verdictError: null };
  const { data } = brief;
  const market = {
    readings: Object.fromEntries(data.readings.map((r) => [r.key, r])),
    missing: data.missing,
  } as MarketData;
  let result: { verdict: Verdict | null; error: string | null; costUsd: number | null };
  try {
    const signals = new Map(Object.entries(data.signals ?? {}));
    result = { ...(await getVerdict(data.analysis, market, data.headlines, signals, data.events ?? [])), error: null };
  } catch (e) {
    result = { verdict: null, error: e instanceof Error ? e.message : String(e), costUsd: null };
  }
  saveVerdict(date, result);
  return { date, verdictError: result.error };
}

/**
 * For the morning job: makes today's brief if there isn't one, or if the one saved was made before
 * the morning's cues were out; otherwise retries its verdict if that failed. Does nothing when NSE
 * is closed. Safe to call repeatedly.
 */
export function completeTodaysBrief() {
  return exclusive(async () => {
    const today = todayIso();
    const closed = marketClosedReason(today);
    if (closed) return { date: today, verdictError: null, skipped: `market closed (${closed})` };
    const brief = readBrief(today);
    // After the open a new brief would only be saved as an update, so the overnight one stays.
    const now = Date.now();
    const canReplace =
      now >= Date.parse(`${today}T${CUES_READY_IST}:00+05:30`) && now < Date.parse(`${today}T${MARKET_OPEN_IST}:00+05:30`);
    if (!brief || (canReplace && madeBeforeCues(brief))) return { ...(await buildBrief()), replaced: Boolean(brief) };
    return redoVerdict(today);
  });
}

export async function getBriefPage(date?: string) {
  await io();
  await scorePendingBriefs();
  const today = todayIso();
  const history = readBriefList();
  return {
    today,
    /** Before the open, the scheduled run can still replace a brief made overnight. */
    beforeOpen: Date.now() < Date.parse(`${today}T${MARKET_OPEN_IST}:00+05:30`),
    brief: readBrief(date ?? today),
    history,
    scorecard: scorecard(history),
  };
}

export async function getTrackRecord() {
  await io();
  await scorePendingBriefs();
  return trackRecord(readBriefList(250));
}

const mark = (hit: boolean | null) => (hit === null ? "–" : hit ? "✓" : "✗");

/** One or two lines on how a graded brief did, for notifications and logs. */
export function summariseOutcome(brief: Brief) {
  const o = brief.outcome;
  if (!o) return `Brief for ${brief.date} isn't graded yet.`;
  if (o.closed) return `Market was closed on ${brief.date}.`;
  const sign = (n: number | null | undefined) => (n == null ? "?" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);
  const holdings = o.holdings?.filter((h) => h.outlookHit !== null) ?? [];
  const parts = [
    `Nifty ${sign(o.changePct)} (${o.direction})`,
    `mood ${mark(o.moodHit)}`,
    `open ${mark(o.openInExpectedRange)}`,
    `range ${mark(o.closeInVixRange)}`,
  ];
  if (o.portfolio?.gradedPct !== undefined) {
    parts.push(`portfolio est ${sign(o.portfolio.estPct)} vs ${sign(o.portfolio.gradedPct)} (close ${sign(o.portfolio.actualPct)})`);
  } else if (o.portfolio) {
    parts.push(`portfolio est ${sign(o.portfolio.estPct)} vs ${sign(o.portfolio.actualPct)}`);
  }
  if (holdings.length) parts.push(`holdings ${holdings.filter((h) => h.outlookHit).length}/${holdings.length} right`);
  return parts.join(" · ");
}

/** Grades finished briefs and describes the latest one. Used by the after-close job. */
export async function scoreBriefs() {
  const graded = await scorePendingBriefs();
  const today = todayIso();
  const brief = readBrief(today);
  if (brief) return { graded, date: today, summary: summariseOutcome(brief) };
  // Don't describe an older brief as today's.
  const summary = marketClosedReason(today) ? "Market closed today." : "No brief was made today.";
  return { graded, date: today, summary };
}
