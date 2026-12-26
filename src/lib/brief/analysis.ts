import type { GapModel, MetalModels, OvernightMoves } from "./calibration";
import type { GiftNifty } from "./gift";
import type { Bar, MarketData, Reading } from "./market";

/**
 * Deterministic pre-market numbers. These ground the AI verdict so it never
 * has to invent figures, and they still work when the AI step is unavailable.
 */

/** The original rule of thumb, still computed so the track record can compare it with the fitted one. */
const OLD_RULE_FACTOR = 0.5;

export type Driver = "gold" | "silver" | "index" | "stock";

export function classifyHolding(symbol: string, name: string | null): Driver {
  const label = `${symbol} ${name ?? ""}`;
  if (/gold/i.test(label)) return "gold";
  if (/silver|silv/i.test(label)) return "silver";
  if (/nifty|bees|index|sensex/i.test(label)) return "index";
  return "stock";
}

/**
 * What a holding's estimate predicts, and so what it is graded against. Index ETFs and stocks
 * follow Nifty's expected opening gap, which says nothing about the rest of the day; metal ETFs
 * are fitted on the day's close.
 */
export function predictionBasis(driver: Driver): "open" | "close" {
  return driver === "gold" || driver === "silver" ? "close" : "open";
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
  /** Typical daily move its market drivers don't explain (1 standard deviation, %). */
  residualVolPct?: number | null;
  /** Mentioned in today's headlines, so it may move on its own news. */
  inNews?: boolean;
};

export type AnalysisContext = {
  gapModel: GapModel;
  metals: MetalModels;
  overnight: OvernightMoves | null;
  gift: GiftNifty | null;
  /** S&P futures since the last US cash close, measured from intraday prices. */
  usFuturesSinceClosePct: number | null;
};

export type GapSource = "actual" | "gift" | "gift-direction" | "fitted" | "rule";

const GAP_SOURCE_LABEL: Record<GapSource, string> = {
  actual: "Nifty's actual move today",
  gift: "GIFT Nifty, as reported in pre-market news",
  "gift-direction": "Overseas cues pointed the other way from GIFT Nifty, so the estimate is set to flat",
  fitted: "Fitted factor × average of the last US session and Asia's opening gap",
  rule: "0.5 × average of US futures and Asia today (fallback rule)",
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

const clampGap = (x: number) => Math.max(-3, Math.min(3, x));

export function analyse(market: MarketData, holdings: HoldingInput[], today: string, ctx: AnalysisContext) {
  const r = market.readings;
  const nifty = r.nifty;

  // Once Nifty has traded today, the open is a fact, not an estimate.
  const marketOpen = nifty?.tradeDate === today;

  const asiaToday = [r.nikkei, r.hangSeng, r.kospi].filter((x): x is Reading => x?.tradeDate === today);
  const asiaAvgPct = average(asiaToday.map((x) => x.changePct));
  const asiaOpenGapPct = average(asiaToday.flatMap((x) => (x.open !== null ? [pct(x.open, x.prevClose)] : [])));
  const usFuturesPct = r.spFut?.changePct ?? null;
  // The US cash session counts only if it finished after Nifty's last close.
  const usSessionPct = r.sp500 && nifty && r.sp500.asOf > nifty.asOf ? r.sp500.changePct : null;
  const globalCuePct = average([usFuturesPct, asiaAvgPct].filter((x): x is number => x !== null));
  const usCuePct = usSessionPct !== null ? usSessionPct + (ctx.usFuturesSinceClosePct ?? 0) : null;
  const fittedCuePct = average([usCuePct, asiaOpenGapPct].filter((x): x is number => x !== null));

  // Every estimator is kept so the track record can show which one actually works.
  // A weaker rupee overnight has tended to mean a lower open (foreign selling).
  const rupeeOvernightPct = !marketOpen ? (ctx.overnight?.usdInrPct ?? null) : null;
  const estimates = {
    rule: globalCuePct !== null ? clampGap(OLD_RULE_FACTOR * globalCuePct) : null,
    fitted:
      fittedCuePct !== null
        ? clampGap(ctx.gapModel.factor * fittedCuePct - (ctx.gapModel.rupeeFactor ?? 0) * (rupeeOvernightPct ?? 0))
        : null,
    gift: ctx.gift?.changePct ?? null,
  };

  let gapSource: GapSource = marketOpen ? "actual" : estimates.gift !== null ? "gift" : estimates.fitted !== null ? "fitted" : "rule";
  let gapPct = marketOpen ? nifty.changePct : (estimates.gift ?? estimates.fitted ?? estimates.rule);
  // A GIFT Nifty direction without a number still overrules overseas cues that point the other way.
  const giftDirection = ctx.gift?.direction;
  if (!marketOpen && estimates.gift === null && giftDirection && gapPct !== null) {
    const disagrees =
      (giftDirection === "up" && gapPct < 0) ||
      (giftDirection === "down" && gapPct > 0) ||
      (giftDirection === "flat" && Math.abs(gapPct) > 0.25);
    if (disagrees) {
      gapPct = 0;
      gapSource = "gift-direction";
    }
  }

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

  // Metal ETFs last priced at the Indian close, so measure the metal from then where possible.
  const sinceIndianClose = !marketOpen && ctx.overnight !== null;
  const goldInrPct = (sinceIndianClose ? ctx.overnight!.goldInrPct : null) ?? inRupees(r.gold, r.usdInr);
  const silverInrPct = (sinceIndianClose ? ctx.overnight!.silverInrPct : null) ?? inRupees(r.silver, r.usdInr);
  const usdInrMonth = monthReturn(market.history.usdInr);
  const goldUsdMonth = monthReturn(market.history.gold);
  const silverUsdMonth = monthReturn(market.history.silver);
  const combine = (a: number | null, b: number | null) =>
    a !== null && b !== null ? ((1 + a / 100) * (1 + b / 100) - 1) * 100 : null;

  // ETFs follow only part of the overnight metal move; the share is fitted on recent history.
  const scaled = (move: number | null, beta: number) => (move === null ? null : move * beta);
  const driverPct: Record<Driver, number | null> = {
    gold: scaled(goldInrPct, ctx.metals.gold.beta),
    silver: scaled(silverInrPct, ctx.metals.silver.beta),
    index: gapPct,
    stock: gapPct,
  };
  const metalLabel = (metal: "Gold" | "Silver", model: MetalModels["gold"]) =>
    `${metal} in ₹ since ${sinceIndianClose ? "the last Indian close" : "overnight"}` +
    (model.fitted ? ` × ${model.beta.toFixed(2)} (how much the ETF has followed it)` : "");

  const impacts = holdings.map((h) => {
    const driver = classifyHolding(h.symbol, h.name);
    // After the open, use each holding's actual move instead of the estimate.
    // Stocks scale the Nifty estimate by their own measured sensitivity, when known.
    const beta = driver === "stock" && h.niftyBeta != null ? h.niftyBeta : null;
    const estimate = beta !== null && gapPct !== null ? gapPct * beta : driverPct[driver];
    const estPct = marketOpen && h.dayChangePct !== null ? h.dayChangePct * 100 : estimate;
    // A stock's own news can swamp the market move, and a metal can move again during Indian
    // hours, so show how far each typically strays from its estimate.
    const spread = marketOpen
      ? null
      : driver === "stock"
        ? (h.residualVolPct ?? null)
        : driver === "gold" || driver === "silver"
          ? (ctx.metals[driver].spreadPct ?? null)
          : null;
    const baseLabel = marketOpen
      ? "Actual move today"
      : beta !== null
        ? `Nifty open × ${beta.toFixed(2)} (its measured sensitivity)`
        : driver === "gold"
          ? metalLabel("Gold", ctx.metals.gold)
          : driver === "silver"
            ? metalLabel("Silver", ctx.metals.silver)
            : DRIVER_LABEL[driver];
    return {
      symbol: h.symbol,
      name: h.name,
      weight: h.weight,
      value: h.value,
      driver,
      driverLabel: h.inNews && !marketOpen ? `${baseLabel} · in today's news, may move on its own` : baseLabel,
      inNews: Boolean(h.inNews),
      estPct,
      estRange: spread !== null && estPct !== null ? { low: estPct - spread, high: estPct + spread } : null,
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
      gapSource,
      gapSourceLabel: GAP_SOURCE_LABEL[gapSource],
      gapEstimates: estimates,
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
      usSessionPct,
      usFuturesSinceClosePct: usSessionPct !== null ? ctx.usFuturesSinceClosePct : null,
      rupeeOvernightPct,
      asiaAvgPct,
      asiaOpenGapPct,
      asiaMarkets: asiaToday.map((x) => x.label),
      combinedPct: globalCuePct,
      beta: OLD_RULE_FACTOR,
      gapModel: ctx.gapModel,
    },
    gift: ctx.gift,
    commodities: {
      goldInrPct,
      silverInrPct,
      measuredSinceIndianClose: sinceIndianClose,
      goldEtfBeta: ctx.metals.gold.fitted ? ctx.metals.gold.beta : null,
      silverEtfBeta: ctx.metals.silver.fitted ? ctx.metals.silver.beta : null,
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
