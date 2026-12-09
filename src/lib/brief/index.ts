import { io } from "next/cache";
import { getPortfolio, todayIso } from "../data";
import { analyse, type HoldingInput } from "./analysis";
import { getGapModel, getMetalModels, overnightMetalMoves } from "./calibration";
import { readGiftNifty } from "./gift";
import { collectMarket } from "./market";
import { collectNews } from "./news";
import { readBrief, readBriefList, saveBrief, scorecard, scorePendingBriefs, trackRecord, type Brief } from "./store";
import { getVerdict, type Verdict } from "./verdict";
import { getSignals } from "../signals";
import { getDriverProfiles, niftyBeta } from "../insights";
import { readUpcomingEvents, refreshEvents } from "../events";

/** Events within this many days are given to Claude and shown in the brief. */
const BRIEF_EVENT_DAYS = 7;

/** Collects data, computes the numbers, asks Claude Code for a verdict, and saves the brief. */
export async function createBrief() {
  const today = todayIso();
  const [portfolio, market, gapModel, metals] = await Promise.all([
    getPortfolio(),
    collectMarket(),
    getGapModel(),
    getMetalModels(),
  ]);
  const profiles = await getDriverProfiles(portfolio.holdings.map((h) => h.symbol));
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
  const [headlines, signals] = await Promise.all([
    collectNews(holdings),
    getSignals(holdings),
    refreshEvents(holdings), // at most once a day; keeps the last list if it fails
  ]);
  const events = readUpcomingEvents(BRIEF_EVENT_DAYS, today);
  const inNews = new Set(headlines.flatMap((h) => h.symbols));
  for (const h of holdings) h.inNews = inNews.has(h.symbol);
  const nifty = market.readings.nifty;
  const analysis = analyse(market, holdings, today, {
    gapModel,
    metals,
    overnight: await overnightMetalMoves(nifty.asOf),
    gift: readGiftNifty(headlines, nifty.price),
  });

  let verdict: Verdict | null = null;
  let error: string | null = null;
  let costUsd: number | null = null;
  try {
    ({ verdict, costUsd } = await getVerdict(analysis, market, headlines, signals, events));
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  saveBrief(today, market, analysis, headlines, signals, events, portfolio.broker, { verdict, error, costUsd });
  await scorePendingBriefs();
  return { date: today, verdictError: error };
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
