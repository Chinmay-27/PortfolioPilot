import { io } from "next/cache";
import { after } from "next/server";
import { getPortfolio, todayIso } from "../data";
import { analyse, type HoldingInput } from "./analysis";
import { futuresSinceUsClose, getGapModel, getMetalModels, overnightMetalMoves } from "./calibration";
import { readGiftNifty } from "./gift";
import { collectMarket, type MarketData } from "./market";
import { collectNews } from "./news";
import { readBrief, readBriefList, saveBrief, saveVerdict, scorecard, scorePendingBriefs, trackRecord, type Brief } from "./store";
import { getVerdict, type Verdict } from "./verdict";
import { getSignals } from "../signals";
import { getDriverProfiles, niftyBeta } from "../insights";
import { readUpcomingEvents, refreshEvents } from "../events";

/** Events within this many days are given to Claude and shown in the brief. */
const BRIEF_EVENT_DAYS = 7;

/** Collects data, computes the numbers, asks Claude Code for a verdict, and saves the brief. */
export async function createBrief() {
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
    futuresSinceUsClose(market.readings.sp500?.tradeDate),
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
export async function retryVerdict(date = todayIso()) {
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

export async function getBriefPage(date?: string) {
  await io();
  await scorePendingBriefs();
  const today = todayIso();
  const history = readBriefList();
  return {
    today,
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
  if (o.portfolio) parts.push(`portfolio est ${sign(o.portfolio.estPct)} vs ${sign(o.portfolio.actualPct)}`);
  if (holdings.length) parts.push(`holdings ${holdings.filter((h) => h.outlookHit).length}/${holdings.length} right`);
  return parts.join(" · ");
}

/** Grades finished briefs and describes the latest one. Used by the after-close job. */
export async function scoreBriefs() {
  const graded = await scorePendingBriefs();
  const latest = readBriefList(1)[0] ?? null;
  return { graded, date: latest?.date ?? null, summary: latest ? summariseOutcome(latest) : "No briefs yet." };
}
