import { io } from "next/cache";
import { getPortfolio, todayIso } from "../data";
import { analyse, type HoldingInput } from "./analysis";
import { collectMarket } from "./market";
import { collectNews } from "./news";
import { readBrief, readBriefList, saveBrief, scorecard, scorePendingBriefs } from "./store";
import { getVerdict, type Verdict } from "./verdict";
import { getSignals } from "../signals";
import { getDriverProfiles, niftyBeta } from "../insights";
import { readUpcomingEvents, refreshEvents } from "../events";

/** Events within this many days are given to Claude and shown in the brief. */
const BRIEF_EVENT_DAYS = 7;

/** Collects data, computes the numbers, asks Claude Code for a verdict, and saves the brief. */
export async function createBrief() {
  const today = todayIso();
  const [portfolio, market] = await Promise.all([getPortfolio(), collectMarket()]);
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
  }));
  const [headlines, signals] = await Promise.all([
    collectNews(holdings),
    getSignals(holdings),
    refreshEvents(holdings), // at most once a day; keeps the last list if it fails
  ]);
  const events = readUpcomingEvents(BRIEF_EVENT_DAYS, today);
  const analysis = analyse(market, holdings, today);

  let verdict: Verdict | null = null;
  let error: string | null = null;
  let costUsd: number | null = null;
  try {
    ({ verdict, costUsd } = await getVerdict(analysis, market, headlines, signals, events));
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  saveBrief(today, market, analysis, headlines, signals, events, { verdict, error, costUsd });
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
