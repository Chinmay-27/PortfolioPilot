import type { Bar, MarketData, Reading } from "./market";

/**
 * Deterministic pre-market numbers. These ground the AI verdict so it never
 * has to invent figures, and they still work when the AI step is unavailable.
 */

/** How much of the global overnight move Nifty typically carries into its open. Rough heuristic. */
const GLOBAL_CUE_BETA = 0.5;

export type Driver = "gold" | "silver" | "index" | "stock";

export function classifyHolding(symbol: string, name: string | null): Driver {
  const label = `${symbol} ${name ?? ""}`;
  if (/gold/i.test(label)) return "gold";
  if (/silver|silv/i.test(label)) return "silver";
  if (/nifty|bees|index|sensex/i.test(label)) return "index";
  return "stock";
}

export type HoldingInput = {
  symbol: string;
  name: string | null;
  value: number | null;
  weight: number;
  avgCost: number;
  price: number | null;
  dayChangePct: number | null;
  /** Measured sensitivity to Nifty over the last 3 years, if known. */
  niftyBeta?: number | null;
};

const DRIVER_LABEL: Record<Driver, string> = {
  gold: "Gold in ₹ overnight",
  silver: "Silver in ₹ overnight",
  index: "Nifty expected open",
  stock: "Market (assumes it moves 1:1 with Nifty)",
};

function pct(a: number, b: number) {
  return (a / b - 1) * 100;
}

function average(xs: number[]) {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

function movingAverage(bars: Bar[], n: number) {
  if (bars.length < n) return null;
  return average(bars.slice(-n).map((b) => b.close));
}

/** Combined % change of a dollar-priced commodity once converted to rupees. */
function inRupees(usd: Reading | undefined, usdInr: Reading | undefined) {
  if (!usd || !usdInr) return null;
  return ((1 + usd.changePct / 100) * (1 + usdInr.changePct / 100) - 1) * 100;
}

function monthReturn(bars: Bar[] | undefined) {
  if (!bars || bars.length < 22) return null;
  return pct(bars.at(-1)!.close, bars.at(-22)!.close);
}

function vixRegime(vix: number) {
  if (vix < 12) return "calm";
  if (vix < 18) return "normal";
  if (vix < 25) return "elevated";
  return "fearful";
}

export function analyse(market: MarketData, holdings: HoldingInput[], today: string) {
  const r = market.readings;
  const nifty = r.nifty;

  // Once Nifty has traded today, the open is a fact, not an estimate.
  const marketOpen = nifty?.tradeDate === today;

  const asiaToday = [r.nikkei, r.hangSeng, r.kospi].filter((x): x is Reading => x?.tradeDate === today);
  const asiaAvgPct = average(asiaToday.map((x) => x.changePct));
  const usFuturesPct = r.spFut?.changePct ?? null;
  const globalCuePct = average([usFuturesPct, asiaAvgPct].filter((x): x is number => x !== null));

  const gapPct = marketOpen
    ? nifty.changePct
    : globalCuePct !== null
      ? Math.max(-3, Math.min(3, GLOBAL_CUE_BETA * globalCuePct))
      : null;

  const lastClose = nifty ? (marketOpen ? nifty.prevClose : nifty.price) : null;
  const expectedOpen = lastClose !== null && gapPct !== null ? lastClose * (1 + gapPct / 100) : null;
  // India VIX is annualised; one trading day is 1/sqrt(252) of it (a ~68% range).
  const dailyMovePct = r.vix ? r.vix.price / Math.sqrt(252) : null;
  const range =
    expectedOpen !== null && dailyMovePct !== null
      ? { low: expectedOpen * (1 - dailyMovePct / 100), high: expectedOpen * (1 + dailyMovePct / 100) }
      : null;

  const niftyBars = market.history.nifty ?? [];
  const dma50 = movingAverage(niftyBars, 50);
  const dma200 = movingAverage(niftyBars, 200);
  const niftyLevel = nifty?.price ?? null;

  const goldInrPct = inRupees(r.gold, r.usdInr);
  const silverInrPct = inRupees(r.silver, r.usdInr);
  const usdInrMonth = monthReturn(market.history.usdInr);
  const goldUsdMonth = monthReturn(market.history.gold);
  const silverUsdMonth = monthReturn(market.history.silver);
  const combine = (a: number | null, b: number | null) =>
    a !== null && b !== null ? ((1 + a / 100) * (1 + b / 100) - 1) * 100 : null;

  const driverPct: Record<Driver, number | null> = {
    gold: goldInrPct,
    silver: silverInrPct,
    index: gapPct,
    stock: gapPct,
  };

  const impacts = holdings.map((h) => {
    const driver = classifyHolding(h.symbol, h.name);
    // After the open, use each holding's actual move instead of the estimate.
    // Stocks scale the Nifty estimate by their own measured sensitivity, when known.
    const beta = driver === "stock" && h.niftyBeta != null ? h.niftyBeta : null;
    const estimate = beta !== null && gapPct !== null ? gapPct * beta : driverPct[driver];
    const estPct = marketOpen && h.dayChangePct !== null ? h.dayChangePct * 100 : estimate;
    return {
      symbol: h.symbol,
      name: h.name,
      weight: h.weight,
      value: h.value,
      driver,
      driverLabel: marketOpen
        ? "Actual move today"
        : beta !== null
          ? `Nifty open × ${beta.toFixed(2)} (its measured sensitivity)`
          : DRIVER_LABEL[driver],
      estPct,
      estRs: h.value !== null && estPct !== null ? (h.value * estPct) / 100 : null,
      vsAvgCostPct: h.price !== null && h.avgCost > 0 ? pct(h.price, h.avgCost) : null,
    };
  });

  const portfolioValue = impacts.reduce((s, i) => s + (i.value ?? 0), 0);
  const portfolioEstRs = impacts.reduce((s, i) => s + (i.estRs ?? 0), 0);

  return {
    date: today,
    marketOpen,
    nifty: {
      lastClose,
      gapPct,
      expectedOpen,
      dailyMovePct,
      range,
      vix: r.vix?.price ?? null,
      vixRegime: r.vix ? vixRegime(r.vix.price) : null,
      dma50,
      dma200,
      aboveDma50: niftyLevel !== null && dma50 !== null ? niftyLevel > dma50 : null,
      aboveDma200: niftyLevel !== null && dma200 !== null ? niftyLevel > dma200 : null,
      from52wHighPct:
        niftyLevel !== null && nifty?.fiftyTwoWeekHigh ? pct(niftyLevel, nifty.fiftyTwoWeekHigh) : null,
      monthReturnPct: monthReturn(niftyBars),
    },
    globalCue: {
      usFuturesPct,
      asiaAvgPct,
      asiaMarkets: asiaToday.map((x) => x.label),
      combinedPct: globalCuePct,
      beta: GLOBAL_CUE_BETA,
    },
    commodities: {
      goldInrPct,
      silverInrPct,
      goldInrMonthPct: combine(goldUsdMonth, usdInrMonth),
      silverInrMonthPct: combine(silverUsdMonth, usdInrMonth),
    },
    portfolio: {
      value: portfolioValue,
      estRs: portfolioEstRs,
      estPct: portfolioValue > 0 ? (portfolioEstRs / portfolioValue) * 100 : null,
      holdings: impacts,
    },
  };
}

export type BriefAnalysis = ReturnType<typeof analyse>;
