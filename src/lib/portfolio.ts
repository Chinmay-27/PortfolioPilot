import type { Cashflow } from "./xirr";

export type TxnType = "BUY" | "SELL";

export type Transaction = {
  id: number;
  symbol: string;
  type: TxnType;
  tradeDate: string;
  quantity: number;
  price: number;
  fees: number;
  notes: string | null;
};

export type Dividend = {
  id: number;
  symbol: string;
  payDate: string;
  amount: number;
  notes: string | null;
};

export type Position = {
  symbol: string;
  quantity: number;
  /** Cost basis of the shares still held (FIFO, including fees). */
  invested: number;
  realizedPnl: number;
  dividends: number;
  firstDate: string;
  /** Buys (negative), sells and dividends (positive) — excludes current value. */
  cashflows: Cashflow[];
};

export class OversellError extends Error {
  constructor(symbol: string, date: string, short: number) {
    super(`This would sell ${short} more ${symbol} shares than you held on ${date}.`);
  }
}

const EPSILON = 1e-9;

/** Chronological order; on the same day, buys are applied before sells. */
function byTradeOrder(a: Transaction, b: Transaction) {
  return (
    a.tradeDate.localeCompare(b.tradeDate) ||
    (a.type === b.type ? 0 : a.type === "BUY" ? -1 : 1) ||
    a.id - b.id
  );
}

/**
 * Replays transactions with FIFO lot matching to get each symbol's open
 * quantity, remaining cost basis and realised P&L.
 * Throws OversellError if a sell exceeds the shares held at that point.
 */
export function buildPositions(transactions: Transaction[], dividends: Dividend[]) {
  const positions = new Map<string, Position & { lots: { qty: number; unitCost: number }[] }>();

  const get = (symbol: string, date: string) => {
    let p = positions.get(symbol);
    if (!p) {
      p = { symbol, quantity: 0, invested: 0, realizedPnl: 0, dividends: 0, firstDate: date, cashflows: [], lots: [] };
      positions.set(symbol, p);
    }
    return p;
  };

  for (const t of [...transactions].sort(byTradeOrder)) {
    const p = get(t.symbol, t.tradeDate);
    const gross = t.quantity * t.price;

    if (t.type === "BUY") {
      const cost = gross + t.fees;
      p.lots.push({ qty: t.quantity, unitCost: cost / t.quantity });
      p.cashflows.push({ date: t.tradeDate, amount: -cost });
      continue;
    }

    let remaining = t.quantity;
    let costOfSold = 0;
    while (remaining > EPSILON && p.lots.length > 0) {
      const lot = p.lots[0];
      const used = Math.min(lot.qty, remaining);
      costOfSold += used * lot.unitCost;
      lot.qty -= used;
      remaining -= used;
      if (lot.qty <= EPSILON) p.lots.shift();
    }
    if (remaining > EPSILON) throw new OversellError(t.symbol, t.tradeDate, remaining);

    const proceeds = gross - t.fees;
    p.realizedPnl += proceeds - costOfSold;
    p.cashflows.push({ date: t.tradeDate, amount: proceeds });
  }

  for (const d of dividends) {
    const p = get(d.symbol, d.payDate);
    if (d.payDate < p.firstDate) p.firstDate = d.payDate;
    p.dividends += d.amount;
    p.cashflows.push({ date: d.payDate, amount: d.amount });
  }

  const result = new Map<string, Position>();
  for (const { lots, ...p } of positions.values()) {
    p.quantity = lots.reduce((s, l) => s + l.qty, 0);
    p.invested = lots.reduce((s, l) => s + l.qty * l.unitCost, 0);
    result.set(p.symbol, p);
  }
  return result;
}
