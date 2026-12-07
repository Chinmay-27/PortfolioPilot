export type Cashflow = { date: string; amount: number };

const DAY_MS = 86_400_000;

export function toUtcMs(isoDate: string) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Days between the earliest and latest cashflow. */
export function spanDays(flows: Cashflow[]) {
  if (flows.length === 0) return 0;
  const times = flows.map((f) => toUtcMs(f.date));
  return (Math.max(...times) - Math.min(...times)) / DAY_MS;
}

/**
 * Annualised internal rate of return for irregular cashflows
 * (negative = money in, positive = money out). Returns null when undefined.
 */
export function xirr(flows: Cashflow[]): number | null {
  const nonZero = flows.filter((f) => f.amount !== 0);
  if (!nonZero.some((f) => f.amount > 0) || !nonZero.some((f) => f.amount < 0)) {
    return null;
  }

  const t0 = Math.min(...nonZero.map((f) => toUtcMs(f.date)));
  const points = nonZero.map((f) => ({
    years: (toUtcMs(f.date) - t0) / (365 * DAY_MS),
    amount: f.amount,
  }));

  const npv = (r: number) =>
    points.reduce((sum, p) => sum + p.amount / Math.pow(1 + r, p.years), 0);
  const dNpv = (r: number) =>
    points.reduce((sum, p) => sum - (p.years * p.amount) / Math.pow(1 + r, p.years + 1), 0);

  // Newton-Raphson first; it converges quickly for typical portfolios.
  let r = 0.1;
  for (let i = 0; i < 100; i++) {
    const value = npv(r);
    const slope = dNpv(r);
    if (!Number.isFinite(value) || !Number.isFinite(slope) || slope === 0) break;
    const next = r - value / slope;
    if (next <= -1) break;
    if (Math.abs(next - r) < 1e-9) return next;
    r = next;
  }

  // Fall back to bisection over a wide bracket.
  let lo = -0.9999;
  let hi = 10;
  while (npv(lo) * npv(hi) > 0 && hi < 1e6) hi *= 10;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const value = npv(mid);
    if (Math.abs(value) < 1e-7 || hi - lo < 1e-10) return mid;
    if (npv(lo) * value < 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}
