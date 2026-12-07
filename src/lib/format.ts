const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const qty = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 });

export const DASH = "—";

export function money(n: number | null | undefined) {
  return n == null ? DASH : inr.format(n);
}

/** Money with an explicit + sign for gains. */
export function signedMoney(n: number | null | undefined) {
  if (n == null) return DASH;
  return (n > 0 ? "+" : "") + inr.format(n);
}

export function percent(n: number | null | undefined, { signed = true } = {}) {
  if (n == null || !Number.isFinite(n)) return DASH;
  const s = (n * 100).toFixed(2) + "%";
  return signed && n > 0 ? "+" + s : s;
}

export function quantity(n: number) {
  return qty.format(n);
}

export function date(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "RELIANCE.NS" -> { ticker: "RELIANCE", exchange: "NSE" } */
export function splitSymbol(symbol: string) {
  if (symbol.endsWith(".NS")) return { ticker: symbol.slice(0, -3), exchange: "NSE" };
  if (symbol.endsWith(".BO")) return { ticker: symbol.slice(0, -3), exchange: "BSE" };
  return { ticker: symbol, exchange: "" };
}

/** Tailwind text colour for a gain/loss value. */
export function tone(n: number | null | undefined) {
  if (n == null || Math.abs(n) < 0.005) return "text-zinc-500 dark:text-zinc-400";
  return n > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";
}

/** For values already in percent units, e.g. 0.45 -> "+0.45%". */
export function pctPoints(n: number | null | undefined, digits = 2) {
  if (n == null || !Number.isFinite(n)) return DASH;
  return (n > 0 ? "+" : "") + n.toFixed(digits) + "%";
}
