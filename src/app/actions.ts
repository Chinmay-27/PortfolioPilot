"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { readKnownSymbols, readOpenSymbols, readTransactions, todayIso } from "@/lib/data";
import { createBrief } from "@/lib/brief";
import { syncGroww } from "@/lib/groww";
import { buildPositions, OversellError, type Transaction } from "@/lib/portfolio";
import { getQuotes, lookupSymbol } from "@/lib/quotes";

export type FormState = {
  ok: boolean;
  message: string;
  /** Echoed back on error so the form keeps what the user typed. */
  values?: Record<string, string>;
} | null;

const SUFFIX = { NSE: ".NS", BSE: ".BO" } as const;

/** "reliance" + NSE -> "RELIANCE.NS"; an explicit .NS/.BO suffix wins. */
function toYahooSymbol(raw: string, exchange: string) {
  const s = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (/\.(NS|BO)$/.test(s)) return s;
  return s + (SUFFIX[exchange as keyof typeof SUFFIX] ?? ".NS");
}

function field(formData: FormData, name: string) {
  return String(formData.get(name) ?? "").trim();
}

function formValues(formData: FormData) {
  return Object.fromEntries([...formData.entries()].map(([k, v]) => [k, String(v)]));
}

function checkDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Enter a valid date.";
  if (date > todayIso()) return "Date can't be in the future.";
  return null;
}

/** Re-runs the FIFO replay to make sure the change doesn't sell shares that weren't held. */
function checkNoOversell(transactions: Transaction[]) {
  try {
    buildPositions(transactions, []);
    return null;
  } catch (e) {
    if (e instanceof OversellError) return e.message;
    throw e;
  }
}

export async function addTransaction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  const fail = (message: string): FormState => ({ ok: false, message, values });

  const rawSymbol = field(formData, "symbol");
  const type = field(formData, "type");
  const tradeDate = field(formData, "date");
  const quantity = Number(field(formData, "quantity"));
  const price = Number(field(formData, "price"));
  const fees = Number(field(formData, "fees") || 0);
  const notes = field(formData, "notes") || null;

  if (!rawSymbol) return fail("Enter a stock symbol.");
  if (type !== "BUY" && type !== "SELL") return fail("Choose Buy or Sell.");
  const dateError = checkDate(tradeDate);
  if (dateError) return fail(dateError);
  if (!(quantity > 0)) return fail("Quantity must be greater than zero.");
  if (!(price >= 0)) return fail("Price can't be negative.");
  if (!(fees >= 0)) return fail("Charges can't be negative.");

  const symbol = toYahooSymbol(rawSymbol, field(formData, "exchange"));
  const quote = await lookupSymbol(symbol);
  if (!quote) return fail(`Couldn't find ${symbol}. Check the symbol and exchange.`);

  const txn: Transaction = { id: Number.MAX_SAFE_INTEGER, symbol, type, tradeDate, quantity, price, fees, notes };
  const oversell = type === "SELL" ? checkNoOversell([...readTransactions(), txn]) : null;
  if (oversell) return fail(oversell);

  db.prepare(
    `INSERT INTO transactions (symbol, type, trade_date, quantity, price, fees, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(symbol, type, tradeDate, quantity, price, fees, notes);

  refresh();
  const verb = type === "BUY" ? "Bought" : "Sold";
  return { ok: true, message: `${verb} ${quantity} × ${quote.name ?? symbol}.` };
}

export async function deleteTransaction(id: number): Promise<FormState> {
  const remaining = readTransactions().filter((t) => t.id !== id);
  const oversell = checkNoOversell(remaining);
  if (oversell) {
    return { ok: false, message: `Can't delete this buy — later sells depend on it. ${oversell}` };
  }
  db.prepare("DELETE FROM transactions WHERE id = ?").run(id);
  refresh();
  return { ok: true, message: "Transaction deleted." };
}

export async function addDividend(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  const fail = (message: string): FormState => ({ ok: false, message, values });

  const rawSymbol = field(formData, "symbol");
  const payDate = field(formData, "date");
  const amount = Number(field(formData, "amount"));
  const notes = field(formData, "notes") || null;

  if (!rawSymbol) return fail("Enter a stock symbol.");
  const dateError = checkDate(payDate);
  if (dateError) return fail(dateError);
  if (!(amount > 0)) return fail("Amount must be greater than zero.");

  const symbol = toYahooSymbol(rawSymbol, field(formData, "exchange"));
  if (!readKnownSymbols().includes(symbol)) {
    return fail(`${symbol} isn't in your holdings or transactions.`);
  }

  db.prepare("INSERT INTO dividends (symbol, pay_date, amount, notes) VALUES (?, ?, ?, ?)").run(
    symbol,
    payDate,
    amount,
    notes,
  );

  refresh();
  return { ok: true, message: `Dividend of ₹${amount.toLocaleString("en-IN")} from ${symbol} recorded.` };
}

export async function deleteDividend(id: number): Promise<FormState> {
  db.prepare("DELETE FROM dividends WHERE id = ?").run(id);
  refresh();
  return { ok: true, message: "Dividend deleted." };
}

export async function refreshPrices() {
  await syncGroww({ force: true });
  await getQuotes(readOpenSymbols(), { force: true });
  refresh();
}

export async function generateBrief(): Promise<FormState> {
  try {
    const { verdictError } = await createBrief();
    refresh();
    return verdictError
      ? { ok: false, message: `Saved the market numbers, but the AI verdict failed: ${verdictError}` }
      : { ok: true, message: "Brief ready." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
