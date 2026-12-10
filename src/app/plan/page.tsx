import { Suspense } from "react";
import { TargetsForm } from "@/components/targets-form";
import { getPlan } from "@/lib/allocation";
import { DASH, money, pctPoints, signedMoney, splitSymbol } from "@/lib/format";

export default function PlanPage({ searchParams }: PageProps<"/plan">) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Plan</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Set the mix you want, then see how to split new money to move toward it without selling anything.
        </p>
      </div>
      <Suspense fallback={<div className="card h-64 animate-pulse" />}>
        <PlanView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function PlanView({ searchParams }: { searchParams: PageProps<"/plan">["searchParams"] }) {
  const { amount: raw } = await searchParams;
  const parsed = typeof raw === "string" ? Number(raw.replace(/[₹,\s]/g, "")) : NaN;
  const amount = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  const plan = await getPlan(amount);
  const drift = plan.rows.filter((r) => Math.abs(r.pct - r.targetPct) >= 5);

  return (
    <>
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Current mix vs target</h2>
          <span className="text-sm tabular-nums text-zinc-500 dark:text-zinc-400">Portfolio {money(plan.total)}</span>
        </div>
        {drift.length > 0 && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            Off target by 5 points or more:{" "}
            {drift.map((r) => `${r.label} ${r.pct.toFixed(0)}% (target ${r.targetPct}%)`).join(", ")}.
          </p>
        )}
        <div className="card overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
              <tr>
                <th className="th text-left">Bucket</th>
                <th className="th">Value</th>
                <th className="th">Now</th>
                <th className="th">Target</th>
                <th className="th text-left">Allocation</th>
                <th className="th text-left">Holdings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {plan.rows.map((r) => (
                <tr key={r.key}>
                  <td className="td text-left font-medium">{r.label}</td>
                  <td className="td text-right">{money(r.value)}</td>
                  <td className="td text-right">{r.pct.toFixed(1)}%</td>
                  <td className="td text-right">{r.targetPct}%</td>
                  <td className="td text-left">
                    <Bar now={r.pct} target={r.targetPct} />
                  </td>
                  <td className="td text-left text-zinc-500 dark:text-zinc-400">
                    {r.holdings.length ? r.holdings.map((s) => splitSymbol(s).ticker).join(", ") : DASH}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <RupeeExposure rupee={plan.rupee} total={plan.total} amount={amount} />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Where should new money go?</h2>
        <form className="card flex flex-wrap items-end gap-4 p-5">
          <div>
            <label htmlFor="amount" className="label">Amount to invest (₹)</label>
            <input id="amount" name="amount" type="number" min="1" step="1" required defaultValue={amount ?? undefined} className="input w-48" />
          </div>
          <button type="submit" className="btn">Split it</button>
        </form>

        {amount && (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
                <tr>
                  <th className="th text-left">Bucket</th>
                  <th className="th text-left">Buy</th>
                  <th className="th">Units</th>
                  <th className="th">Price</th>
                  <th className="th">Cost</th>
                  <th className="th">Mix after</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {plan.rows.map((r) => {
                  const buying = r.spend > 0;
                  return (
                    <tr key={r.key} className={buying ? "" : "text-zinc-400 dark:text-zinc-500"}>
                      <td className="td text-left">{r.label}</td>
                      <td className="td text-left">
                        {!buying ? (
                          r.add > 0 && r.symbol ? `Less than one unit of ${splitSymbol(r.symbol).ticker}` : "Nothing"
                        ) : r.symbol ? (
                          <>
                            <span className="font-medium">{splitSymbol(r.symbol).ticker}</span>
                            {r.name && <div className="text-xs text-zinc-500 dark:text-zinc-400">{r.name}</div>}
                          </>
                        ) : (
                          "Stocks of your choice"
                        )}
                      </td>
                      <td className="td text-right">{r.symbol && buying ? r.units : DASH}</td>
                      <td className="td text-right">{r.symbol && buying ? money(r.price) : DASH}</td>
                      <td className="td text-right font-medium">{buying ? money(r.spend) : DASH}</td>
                      <td className="td text-right">
                        {r.pctAfter.toFixed(1)}% <span className="text-xs text-zinc-500 dark:text-zinc-400">/ {r.targetPct}%</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-zinc-200 dark:border-zinc-800">
                <tr>
                  <td className="td text-left font-medium" colSpan={4}>
                    Total{plan.leftover >= 1 && <span className="font-normal text-zinc-500 dark:text-zinc-400"> · {money(plan.leftover)} left over after rounding to whole units</span>}
                  </td>
                  <td className="td text-right font-semibold">{money(plan.spent)}</td>
                  <td className="td" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          New money goes first to the buckets furthest below target. It buys more of what you already hold in a bucket,
          or a common low-cost ETF if you hold nothing there. Prices are the latest quotes. Nothing is sold.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Targets</h2>
        {!plan.saved && (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            These are starting values for a long-term investor, not saved yet. Change them to fit you.
          </p>
        )}
        <TargetsForm buckets={plan.rows.map((r) => ({ key: r.key, label: r.label, targetPct: r.targetPct }))} />
      </section>
    </>
  );
}

/** How the portfolio has moved with the rupee, and how the planned purchase would change that. */
function RupeeExposure({
  rupee,
  total,
  amount,
}: {
  rupee: Awaited<ReturnType<typeof getPlan>>["rupee"];
  total: number;
  amount: number | null;
}) {
  if (rupee.nowPct === null) return null;
  const hedged = Math.abs(rupee.nowPct) < 0.2;
  return (
    <div className="card space-y-2 p-4 text-sm">
      <p>
        <span className="font-medium">Rupee exposure:</span> when the rupee has weakened 1% against the dollar, your
        portfolio has moved about <span className="font-medium tabular-nums">{pctPoints(rupee.nowPct)}</span> (
        {signedMoney((rupee.nowPct / 100) * total)}).{" "}
        {hedged
          ? "Gold gains and equity losses roughly cancel out, so a falling rupee barely moves the total."
          : rupee.nowPct > 0
            ? "You gain when the rupee falls, mostly through gold."
            : "You lose when the rupee falls, mostly through Indian equities."}
      </p>
      {rupee.buckets.length > 0 && (
        <p className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {rupee.buckets.map((b) => `${b.label} ${pctPoints(b.pctPoints)}`).join(" · ")}
        </p>
      )}
      {amount && rupee.afterPct !== null && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          After the purchase below: <span className="tabular-nums">{pctPoints(rupee.afterPct)}</span> per 1% fall in the
          rupee.
        </p>
      )}
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Measured on weekly moves over 2 years. These links are loose (most correlations 0.2–0.4), so read them as
        tendencies.
        {rupee.unmeasured.length > 0 &&
          ` Not enough history for ${rupee.unmeasured.map((s) => splitSymbol(s).ticker).join(", ")}, counted as 0.`}
      </p>
    </div>
  );
}

/** Current weight as a bar, with a tick at the target. */
function Bar({ now, target }: { now: number; target: number }) {
  return (
    <div className="relative h-2 w-40 rounded-full bg-zinc-100 dark:bg-zinc-800" title={`${now.toFixed(1)}% now, ${target}% target`}>
      <div className="h-2 rounded-full bg-zinc-400 dark:bg-zinc-500" style={{ width: `${Math.min(100, now)}%` }} />
      <div className="absolute -top-1 h-4 w-0.5 bg-zinc-900 dark:bg-zinc-100" style={{ left: `${Math.min(100, target)}%` }} />
    </div>
  );
}
