import { io } from "next/cache";
import { getPortfolio, todayIso } from "../data";
import { analyse, type HoldingInput } from "./analysis";
import { collectMarket } from "./market";
import { collectNews } from "./news";
import { readBrief, readBriefList, saveBrief, scorecard, scorePendingBriefs } from "./store";
import { getVerdict, type Verdict } from "./verdict";

/** Collects data, computes the numbers, asks Claude Code for a verdict, and saves the brief. */
export async function createBrief() {
  const today = todayIso();
  const [portfolio, market] = await Promise.all([getPortfolio(), collectMarket()]);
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
  }));
  const headlines = await collectNews(holdings);
  const analysis = analyse(market, holdings, today);

  let verdict: Verdict | null = null;
  let error: string | null = null;
  let costUsd: number | null = null;
  try {
    ({ verdict, costUsd } = await getVerdict(analysis, market, headlines));
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  saveBrief(today, market, analysis, headlines, { verdict, error, costUsd });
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
