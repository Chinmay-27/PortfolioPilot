/**
 * Reads trade history from a broker's CSV export (Groww's order history, a contract
 * note summary, or any sheet with date / buy-sell / symbol / quantity / price columns).
 * Column names vary by broker, so headers are matched loosely.
 */

export type ParsedTrade = {
  row: number;
  /** Ticker or company name as written in the file. */
  rawSymbol: string;
  isin: string | null;
  exchange: string | null;
  type: "BUY" | "SELL";
  tradeDate: string;
  quantity: number;
  price: number;
  fees: number;
};

export type ParseResult = { trades: ParsedTrade[]; problems: string[]; columns: Record<string, string> };

const COLUMNS: Record<string, string[]> = {
  symbol: ["symbol", "tradingsymbol", "stocksymbol", "scrip", "scripname", "ticker", "stockname", "stock", "name", "companyname", "instrument", "security", "securityname"],
  isin: ["isin"],
  type: ["type", "transactiontype", "buysell", "side", "action", "tradetype", "buyorsell"],
  date: ["date", "tradedate", "orderdate", "executiondate", "transactiondate", "datetime", "executiontime", "ordertime"],
  quantity: ["quantity", "qty", "shares", "units", "filledqty", "executedqty", "tradedqty"],
  price: ["price", "avgprice", "averageprice", "tradeprice", "rate", "executionprice", "priceperunit", "tradedprice"],
  value: ["value", "amount", "tradevalue", "total", "netamount", "ordervalue"],
  fees: ["fees", "charges", "brokerage", "totalcharges"],
  exchange: ["exchange"],
  status: ["status", "orderstatus"],
};
/**
 * Fallback when no header matches exactly: a header containing one of these, e.g.
 * "Execution date and time". Not used for buy/sell, where "Order type" means market/limit.
 */
const CONTAINS: Record<string, string[]> = {
  symbol: ["symbol"],
  date: ["date"],
  quantity: ["qty", "quantity"],
  price: ["price"],
};
const REQUIRED = ["symbol", "type", "date", "quantity"] as const;

function findColumn(header: string[], col: string) {
  const exact = COLUMNS[col].map((a) => header.indexOf(a)).find((i) => i !== -1);
  if (exact !== undefined) return exact;
  const loose = header.findIndex((h) => (CONTAINS[col] ?? []).some((hint) => h.includes(hint)));
  return loose === -1 ? undefined : loose;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** RFC 4180-ish: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  // Blank lines are kept so row numbers in messages match the file.
  return rows.map((r) => r.map((f) => f.trim()));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Day-first, as Indian brokers write dates. Returns YYYY-MM-DD or null. */
export function parseDate(raw: string) {
  const s = raw.trim().split(/[ T](?=\d{1,2}:)/)[0];
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return iso(year(+m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{2,4})$/);
  if (m && MONTHS.includes(m[2].toLowerCase())) return iso(year(+m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m && MONTHS.includes(m[1].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  return null;
}

function year(y: number) {
  return y < 100 ? 2000 + y : y;
}

function iso(y: number, m: number, d: number) {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

function num(raw: string | undefined) {
  if (raw === undefined || raw === "") return null;
  const n = Number(raw.replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function parseTrades(text: string): ParseResult {
  const rows = parseCsv(text.replace(/^﻿/, ""));
  // Exports often start with a few title lines; the header is the first row naming the required columns.
  const headerIndex = rows.findIndex((r) => {
    const names = r.map(norm);
    return REQUIRED.every((col) => findColumn(names, col) !== undefined);
  });
  if (headerIndex === -1) {
    return {
      trades: [],
      problems: ["Couldn't find a header row with date, buy/sell, symbol and quantity columns."],
      columns: {},
    };
  }

  const header = rows[headerIndex].map(norm);
  const index: Record<string, number> = {};
  const columns: Record<string, string> = {};
  for (const col of Object.keys(COLUMNS)) {
    // Prefer the alias listed first, e.g. "symbol" over "name" when both exist.
    const i = findColumn(header, col);
    if (i !== undefined) {
      index[col] = i;
      columns[col] = rows[headerIndex][i];
    }
  }

  const trades: ParsedTrade[] = [];
  const problems: string[] = [];
  rows.slice(headerIndex + 1).forEach((r, k) => {
    const rowNumber = headerIndex + k + 2;
    if (r.every((f) => f === "")) return;
    const get = (col: string) => (index[col] !== undefined ? r[index[col]] : undefined);
    const status = get("status");
    if (status && !/execut|complete|success|traded|filled/i.test(status)) return;

    const rawType = get("type") ?? "";
    const type = /^b/i.test(rawType) ? "BUY" : /^s/i.test(rawType) ? "SELL" : null;
    const tradeDate = parseDate(get("date") ?? "");
    const quantity = num(get("quantity"));
    const value = num(get("value"));
    const price = num(get("price")) ?? (value !== null && quantity ? value / quantity : null);
    const rawSymbol = get("symbol") ?? "";

    const missing = [
      !rawSymbol && "symbol",
      !type && "buy/sell",
      !tradeDate && "date",
      !(quantity && quantity > 0) && "quantity",
      !(price !== null && price >= 0) && "price",
    ].filter(Boolean);
    if (missing.length) {
      problems.push(`Row ${rowNumber}: couldn't read ${missing.join(", ")}.`);
      return;
    }
    trades.push({
      row: rowNumber,
      rawSymbol,
      isin: get("isin") || null,
      exchange: get("exchange") || null,
      type: type!,
      tradeDate: tradeDate!,
      quantity: quantity!,
      price: price!,
      fees: Math.max(0, num(get("fees")) ?? 0),
    });
  });
  return { trades, problems, columns };
}

/** Company name without the words brokers add or drop, for matching names to holdings. */
export function nameKey(name: string) {
  return norm(name.replace(/\b(limited|ltd|corporation|corp|company|co|india|industries|etf|fund|the)\b\.?/gi, ""));
}
