import { io } from "next/cache";
import { classifyHolding } from "./brief/analysis";
import { getRupeeSensitivities } from "./brief/calibration";
import { getPortfolio } from "./data";
import { db } from "./db";
import { getQuotes } from "./quotes";

/**
 * Target mix by asset bucket, and how to split new money so the portfolio moves
 * toward it without selling anything.
 */

export const BUCKETS = [
  { key: "largeIndex", label: "Large-cap index", defaultPct: 60, fallback: "NIFTYBEES.NS" },
  { key: "midIndex", label: "Mid/small-cap index", defaultPct: 15, fallback: "MID150BEES.NS" },
  { key: "stocks", label: "Individual stocks", defaultPct: 10, fallback: null },
  { key: "gold", label: "Gold", defaultPct: 12, fallback: "GOLDBEES.NS" },
  { key: "silver", label: "Silver", defaultPct: 3, fallback: "SILVERBEES.NS" },
] as const;

export type BucketKey = (typeof BUCKETS)[number]["key"];

export function bucketOf(symbol: string, name: string | null): BucketKey {
  const driver = classifyHolding(symbol, name);
  if (driver === "gold" || driver === "silver") return driver;
  if (driver === "stock") return "stocks";
  return /mid|small/i.test(`${symbol} ${name ?? ""}`) ? "midIndex" : "largeIndex";
}

/** Saved targets in percent, or the starting defaults when none are saved. */
export function readTargets(): Record<BucketKey, number> {
  const rows = db.prepare("SELECT bucket, pct FROM targets").all() as { bucket: string; pct: number }[];
  const saved = new Map(rows.map((r) => [r.bucket, r.pct]));
  return Object.fromEntries(BUCKETS.map((b) => [b.key, saved.get(b.key) ?? b.defaultPct])) as Record<BucketKey, number>;
}

export function hasSavedTargets() {
  return (db.prepare("SELECT COUNT(*) AS n FROM targets").get() as { n: number }).n > 0;
}

export function writeTargets(targets: Record<BucketKey, number>) {
  const upsert = db.prepare(
    "INSERT INTO targets (bucket, pct) VALUES (?, ?) ON CONFLICT (bucket) DO UPDATE SET pct = excluded.pct",
  );
  for (const b of BUCKETS) upsert.run(b.key, targets[b.key]);
}

/**
 * Splits `amount` across buckets: first toward whichever are below target (in proportion to
 * how far below), and anything left over in line with the targets themselves.
 */
export function splitNewMoney(current: Record<BucketKey, number>, targetPct: Record<BucketKey, number>, amount: number) {
  const totalAfter = BUCKETS.reduce((s, b) => s + current[b.key], 0) + amount;
  const deficit = Object.fromEntries(
    BUCKETS.map((b) => [b.key, Math.max(0, (targetPct[b.key] / 100) * totalAfter - current[b.key])]),
  ) as Record<BucketKey, number>;
  const totalDeficit = BUCKETS.reduce((s, b) => s + deficit[b.key], 0);
  return Object.fromEntries(
    BUCKETS.map((b) => [
      b.key,
      totalDeficit >= amount
        ? (amount * deficit[b.key]) / totalDeficit
        : deficit[b.key] + ((amount - totalDeficit) * targetPct[b.key]) / 100,
    ]),
  ) as Record<BucketKey, number>;
}

export async function getPlan(amount: number | null) {
  await io();
  const portfolio = await getPortfolio();
  const targets = readTargets();

  const current = Object.fromEntries(BUCKETS.map((b) => [b.key, 0])) as Record<BucketKey, number>;
  const members = new Map<BucketKey, typeof portfolio.holdings>();
  for (const h of portfolio.holdings) {
    const key = bucketOf(h.symbol, h.name);
    current[key] += h.value ?? 0;
    members.set(key, [...(members.get(key) ?? []), h]);
  }
  const total = BUCKETS.reduce((s, b) => s + current[b.key], 0);

  // Buy more of what you already hold in a bucket, otherwise a common, liquid ETF.
  // Individual stocks are never picked for you.
  const instrument = Object.fromEntries(
    BUCKETS.map((b) => [b.key, b.key === "stocks" ? null : (members.get(b.key)?.[0]?.symbol ?? b.fallback)]),
  ) as Record<BucketKey, string | null>;
  const instruments = Object.values(instrument).filter((s): s is string => s !== null);
  const [quotes, rupee] = await Promise.all([
    getQuotes(instruments),
    getRupeeSensitivities([...new Set([...portfolio.holdings.map((h) => h.symbol), ...instruments])]),
  ]);

  const split = amount && amount > 0 ? splitNewMoney(current, targets, amount) : null;
  const price = (key: BucketKey) => (instrument[key] ? (quotes.get(instrument[key]!)?.price ?? null) : null);

  // ETFs trade in whole units: round each share down, then spend what's left one unit at a
  // time on whichever affordable bucket is furthest below its target.
  const units = Object.fromEntries(
    BUCKETS.map((b) => {
      const p = price(b.key);
      return [b.key, p && split ? Math.floor(split[b.key] / p) : 0];
    }),
  ) as Record<BucketKey, number>;
  const spendOf = (key: BucketKey) => (instrument[key] ? units[key] * (price(key) ?? 0) : (split?.[key] ?? 0));
  if (amount && split) {
    for (;;) {
      const left = amount - BUCKETS.reduce((s, b) => s + spendOf(b.key), 0);
      const totalAfter = total + amount;
      const next = BUCKETS.filter((b) => (price(b.key) ?? Infinity) <= left)
        .map((b) => ({ key: b.key, gap: (targets[b.key] / 100) * totalAfter - (current[b.key] + spendOf(b.key)) }))
        .filter((c) => c.gap > 0)
        .sort((a, b) => b.gap - a.gap)[0];
      if (!next) break;
      units[next.key]++;
    }
  }

  const rows = BUCKETS.map((b) => {
    const symbol = instrument[b.key];
    const add = split?.[b.key] ?? 0;
    return {
      key: b.key,
      label: b.label,
      targetPct: targets[b.key],
      value: current[b.key],
      pct: total > 0 ? (current[b.key] / total) * 100 : 0,
      holdings: (members.get(b.key) ?? []).map((h) => h.symbol),
      symbol,
      name: symbol ? (quotes.get(symbol)?.name ?? null) : null,
      price: price(b.key),
      add,
      units: units[b.key],
      spend: spendOf(b.key),
    };
  });

  const spent = rows.reduce((s, r) => s + r.spend, 0);
  const totalAfter = total + spent;

  // Rupee exposure: the portfolio's % move per 1% weakening of the rupee, now and after buying.
  // New money in "stocks of your choice" is assumed to behave like the stocks already held.
  const rupeeRs = (key: BucketKey) =>
    (members.get(key) ?? []).reduce((s, h) => s + (h.value ?? 0) * (rupee.get(h.symbol)?.beta ?? 0), 0);
  const bucketBeta = (key: BucketKey) => (current[key] > 0 ? rupeeRs(key) / current[key] : 0);
  const rupeeBuckets = BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    pctPoints: total > 0 ? rupeeRs(b.key) / total : 0,
  })).filter((b) => b.pctPoints !== 0);
  const addedRs = rows.reduce((s, r) => {
    const beta = r.symbol ? (rupee.get(r.symbol)?.beta ?? 0) : bucketBeta(r.key);
    return s + r.spend * beta;
  }, 0);
  const heldRs = BUCKETS.reduce((s, b) => s + rupeeRs(b.key), 0);
  const unmeasured = portfolio.holdings.filter((h) => !rupee.get(h.symbol)).map((h) => h.symbol);

  return {
    rupee: {
      nowPct: total > 0 ? heldRs / total : null,
      afterPct: amount && totalAfter > 0 ? (heldRs + addedRs) / totalAfter : null,
      buckets: rupeeBuckets,
      unmeasured,
    },
    total,
    amount,
    targets,
    saved: hasSavedTargets(),
    rows: rows.map((r) => ({ ...r, pctAfter: totalAfter > 0 ? ((r.value + r.spend) / totalAfter) * 100 : 0 })),
    spent,
    leftover: amount ? amount - spent : 0,
  };
}
