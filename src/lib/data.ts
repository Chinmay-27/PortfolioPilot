import { io } from "next/cache";
import { db } from "./db";
import { readBrokerHoldings, readBrokerState, syncGroww } from "./groww";
import { buildPositions, type Dividend, type Transaction } from "./portfolio";
import { getCachedQuotes, getQuotes } from "./quotes";
import { spanDays, xirr, type Cashflow } from "./xirr";

/** XIRR over very short periods annualises into meaningless numbers. */
const MIN_XIRR_DAYS = 30;

type TransactionRow = {
  id: number;
  symbol: string;
  type: "BUY" | "SELL";
  trade_date: string;
  quantity: number;
  price: number;
  fees: number;
  notes: string | null;
};

type DividendRow = {
  id: number;
  symbol: string;
  pay_date: string;
  amount: number;
  notes: string | null;
};

// Sync readers, safe to call from Server Actions. Server Components should use the async versions below.
export function readTransactions(): Transaction[] {
  const rows = db
    .prepare("SELECT * FROM transactions ORDER BY trade_date DESC, id DESC")
    .all() as TransactionRow[];
  return rows.map((r) => ({
    id: r.id,
    symbol: r.symbol,
    type: r.type,
    tradeDate: r.trade_date,
    quantity: r.quantity,
    price: r.price,
    fees: r.fees,
    notes: r.notes,
  }));
}

export function readDividends(): Dividend[] {
  const rows = db
    .prepare("SELECT * FROM dividends ORDER BY pay_date DESC, id DESC")
    .all() as DividendRow[];
  return rows.map((r) => ({
    id: r.id,
    symbol: r.symbol,
    payDate: r.pay_date,
    amount: r.amount,
    notes: r.notes,
  }));
}

/** True once holdings have been synced from a broker; the snapshot then replaces transaction-derived holdings. */
function usingBroker() {
  return Boolean(readBrokerState()?.syncedAt);
}

/** Symbols currently held, from the broker snapshot when connected, else from transactions. */
export function readOpenSymbols() {
  if (usingBroker()) return readBrokerHoldings().map((h) => h.symbol);
  const positions = buildPositions(readTransactions(), []);
  return [...positions.values()].filter((p) => p.quantity > 0).map((p) => p.symbol);
}

/** Current holdings with company names, for event lookups and labels. */
export function readHoldingRefs() {
  const names = companyNames();
  return readOpenSymbols().map((symbol) => ({ symbol, name: names[symbol] ?? null }));
}

/** Symbols that appear in transactions or the broker snapshot. */
export function readKnownSymbols() {
  const traded = db.prepare("SELECT DISTINCT symbol FROM transactions").all() as { symbol: string }[];
  const held = usingBroker() ? readBrokerHoldings().map((h) => h.symbol) : [];
  return [...new Set([...traded.map((r) => r.symbol), ...held])].sort();
}

export function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function xirrOrNull(flows: Cashflow[]) {
  return spanDays(flows) >= MIN_XIRR_DAYS ? xirr(flows) : null;
}

export async function getTransactions() {
  await io();
  return { transactions: readTransactions(), names: companyNames() };
}

export async function getDividends() {
  await io();
  return { dividends: readDividends(), names: companyNames() };
}

/** Symbols for form suggestions. */
export async function getKnownSymbols() {
  await io();
  return readKnownSymbols();
}

function companyNames() {
  const names: Record<string, string> = {};
  for (const [symbol, q] of getCachedQuotes()) if (q.name) names[symbol] = q.name;
  return names;
}

export type Holding = Awaited<ReturnType<typeof getPortfolio>>["holdings"][number];

type OpenPosition = {
  symbol: string;
  quantity: number;
  invested: number;
  realizedPnl: number;
  dividends: number;
  /** Null when there's no trade history matching this holding, so XIRR can't be computed. */
  cashflows: Cashflow[] | null;
};

export async function getPortfolio() {
  await io();
  await syncGroww();
  const broker = readBrokerState();
  const fromBroker = usingBroker();
  const positions = buildPositions(readTransactions(), readDividends());

  const open: OpenPosition[] = fromBroker
    ? readBrokerHoldings().map((b) => {
        const p = positions.get(b.symbol);
        const matches = p !== undefined && Math.abs(p.quantity - b.quantity) < 1e-6;
        return {
          symbol: b.symbol,
          quantity: b.quantity,
          invested: b.quantity * b.avgPrice,
          realizedPnl: p?.realizedPnl ?? 0,
          dividends: p?.dividends ?? 0,
          cashflows: matches ? p.cashflows : null,
        };
      })
    : [...positions.values()].filter((p) => p.quantity > 0);

  const openSymbols = new Set(open.map((o) => o.symbol));
  const closedPositions = [...positions.values()].filter(
    (p) => !openSymbols.has(p.symbol) && p.quantity <= 0,
  );

  const quotes = await getQuotes([...openSymbols]);
  const names = companyNames();
  const today = todayIso();

  const holdings = open.map((p) => {
    const quote = quotes.get(p.symbol);
    const price = quote?.price ?? null;
    const value = price !== null ? p.quantity * price : null;
    const unrealized = value !== null ? value - p.invested : null;
    const dayChange =
      price !== null && quote?.prevClose != null ? p.quantity * (price - quote.prevClose) : null;
    return {
      symbol: p.symbol,
      name: names[p.symbol] ?? null,
      quantity: p.quantity,
      avgCost: p.invested / p.quantity,
      invested: p.invested,
      price,
      stale: quote?.stale ?? true,
      value,
      unrealized,
      unrealizedPct: unrealized !== null && p.invested > 0 ? unrealized / p.invested : null,
      dayChange,
      dayChangePct:
        dayChange !== null && quote?.prevClose ? (price! - quote.prevClose) / quote.prevClose : null,
      realizedPnl: p.realizedPnl,
      dividends: p.dividends,
      weight: 0,
      hasHistory: p.cashflows !== null,
      xirr:
        value !== null && p.cashflows
          ? xirrOrNull([...p.cashflows, { date: today, amount: value }])
          : null,
    };
  });

  const closed = closedPositions.map((p) => ({
    symbol: p.symbol,
    name: names[p.symbol] ?? null,
    realizedPnl: p.realizedPnl,
    dividends: p.dividends,
    xirr: xirrOrNull(p.cashflows),
  }));

  const sum = (xs: (number | null)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);
  const currentValue = sum(holdings.map((h) => h.value));
  for (const h of holdings) h.weight = h.value && currentValue ? h.value / currentValue : 0;
  holdings.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

  const invested = sum(holdings.map((h) => h.invested));
  const unrealized = sum(holdings.map((h) => h.unrealized));
  const dayChange = sum(holdings.map((h) => h.dayChange));
  const realized = sum([...open, ...closedPositions].map((p) => p.realizedPnl));
  const dividends = sum([...open, ...closedPositions].map((p) => p.dividends));

  // Portfolio XIRR needs dated cashflows for every holding.
  const missingHistory = open.some((o) => o.cashflows === null);
  const allFlows = [...open.flatMap((o) => o.cashflows ?? []), ...closedPositions.flatMap((p) => p.cashflows)];
  if (currentValue > 0) allFlows.push({ date: today, amount: currentValue });

  const fetchedTimes = holdings.map((h) => quotes.get(h.symbol)?.fetchedAt ?? 0).filter(Boolean);

  return {
    holdings,
    closed,
    summary: {
      invested,
      currentValue,
      unrealized,
      unrealizedPct: invested > 0 ? unrealized / invested : null,
      dayChange,
      dayChangePct: currentValue - dayChange > 0 ? dayChange / (currentValue - dayChange) : null,
      realized,
      dividends,
      totalReturn: unrealized + realized + dividends,
      xirr: missingHistory ? null : xirrOrNull(allFlows),
      missingHistory,
    },
    broker: broker && { name: "Groww", active: fromBroker, ...broker },
    pricesUpdatedAt: fetchedTimes.length ? Math.min(...fetchedTimes) : null,
    anyStale: holdings.some((h) => h.stale),
  };
}
