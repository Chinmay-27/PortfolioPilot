import { Suspense, type ReactNode } from "react";
import { TargetsForm } from "@/components/targets-form";
import { PlanMixBars } from "@/components/plan-mix-bars";
import { Chip, Notice, PageHeader, Panel } from "@/components/ui";
import { Amount } from "@/components/figures";
import { BUCKETS, getPlan } from "@/lib/allocation";
import { DASH, money, pctPoints, signedMoney, splitSymbol, tone } from "@/lib/format";

type Plan = Awaited<ReturnType<typeof getPlan>>;

/** Bucket colours match the Dashboard's allocation ring: chart-1..5 in BUCKETS order. */
const colorOf = (key: string) => `var(--color-chart-${BUCKETS.findIndex((b) => b.key === key) + 1})`;

export default function PlanPage({ searchParams }: PageProps<"/plan">) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Plan"
        subtitle="Set the mix you want, then see how to split new money to move toward it without selling anything."
        actions={
          <a href="#new-money" className="btn-ghost">
            Split new money
          </a>
        }
      />
      <Suspense fallback={<PlanSkeleton />}>
        <PlanView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function PlanSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card h-80 animate-pulse lg:col-span-2" />
        <div className="card h-80 animate-pulse" />
      </div>
      <div className="card h-72 animate-pulse" />
    </div>
  );
}

async function PlanView({ searchParams }: { searchParams: PageProps<"/plan">["searchParams"] }) {
  const { amount: raw } = await searchParams;
  const parsed = typeof raw === "string" ? Number(raw.replace(/[₹,\s]/g, "")) : NaN;
  const amount = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  const plan = await getPlan(amount);
  const drift = plan.rows.filter((r) => Math.abs(r.pct - r.targetPct) >= 5);
  const biggest = [...plan.rows].sort((a, b) => Math.abs(b.pct - b.targetPct) - Math.abs(a.pct - a.targetPct))[0];
  const hasRupee = plan.rupee.nowPct !== null;

  return (
    <>
      {drift.length > 0 && (
        <Notice>
          Off target by 5 points or more:{" "}
          {drift.map((r) => `${r.label} ${r.pct.toFixed(0)}% (target ${r.targetPct}%)`).join(", ")}.
        </Notice>
      )}

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="card min-w-0 p-6 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm text-zinc-400">Portfolio</h2>
              <div className="mt-1 text-5xl font-medium tracking-tight text-zinc-50 tabular-nums">
                <Amount value={plan.total} />
              </div>
              {biggest && (
                <p className="mt-2 text-sm text-zinc-500">
                  Biggest gap: <span className="text-zinc-300">{biggest.label}</span>{" "}
                  <span className="tabular-nums">
                    {biggest.pct.toFixed(1)}% now vs {biggest.targetPct}% target ({pts(biggest.pct - biggest.targetPct)})
                  </span>
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {drift.length > 0 ? (
                <Chip tone="amber">
                  {drift.length} of {plan.rows.length} off by 5+ points
                </Chip>
              ) : (
                <Chip tone="lime">All within 5 points</Chip>
              )}
              <Chip tone="outline">{plan.saved ? "Targets saved" : "Starting targets"}</Chip>
            </div>
          </div>
          <div className="mt-8">
            <PlanMixBars
              buckets={plan.rows.map((r) => ({
                key: r.key,
                label: r.label,
                color: colorOf(r.key),
                value: r.value,
                pct: r.pct,
                targetPct: r.targetPct,
              }))}
            />
          </div>
        </div>

        <Panel
          title="Targets"
          subtitle={
            plan.saved
              ? "The mix you want, as a share of the portfolio."
              : "These are starting values for a long-term investor, not saved yet. Change them to fit you."
          }
        >
          <TargetsForm
            buckets={plan.rows.map((r) => ({ key: r.key, label: r.label, targetPct: r.targetPct, color: colorOf(r.key) }))}
          />
        </Panel>
      </section>

      <Panel flush title="Current mix vs target" subtitle={<>By bucket, at current prices · portfolio {money(plan.total)}</>}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-y border-zinc-800 text-right">
              <tr>
                <th className="th text-left">Bucket</th>
                <th className="th">Value</th>
                <th className="th">Now</th>
                <th className="th">Target</th>
                <th className="th">Gap</th>
                <th className="th text-left">Allocation</th>
                <th className="th text-left">Holdings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {plan.rows.map((r) => {
                const gap = r.pct - r.targetPct;
                return (
                  <tr key={r.key} className="hover:bg-zinc-800/40">
                    <td className="td text-left">
                      <span className="flex items-center gap-2.5 font-medium text-zinc-50">
                        <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: colorOf(r.key) }} />
                        {r.label}
                      </span>
                    </td>
                    <td className="td text-right">
                      <Amount value={r.value} />
                    </td>
                    <td className="td text-right text-zinc-50">{r.pct.toFixed(1)}%</td>
                    <td className="td text-right text-zinc-400">{r.targetPct}%</td>
                    <td className={`td text-right ${Math.abs(gap) >= 5 ? "text-amber-300" : "text-zinc-500"}`}>{pts(gap)}</td>
                    <td className="td text-left">
                      <Bar now={r.pct} target={r.targetPct} color={colorOf(r.key)} />
                    </td>
                    <td className="td text-left text-zinc-400">
                      {r.holdings.length ? r.holdings.map((s) => splitSymbol(s).ticker).join(", ") : DASH}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Footnote>
          Gap is now minus target, in percentage points; 5 or more is flagged. On each bar the white tick marks the target.
        </Footnote>
      </Panel>

      <section className="grid gap-6 lg:grid-cols-3">
        <div id="new-money" className={`min-w-0 scroll-mt-6 ${hasRupee ? "lg:col-span-2" : "lg:col-span-3"}`}>
          <NewMoney plan={plan} amount={amount} />
        </div>
        {hasRupee && <RupeeExposure rupee={plan.rupee} total={plan.total} amount={amount} />}
      </section>
    </>
  );
}

/** The new-money calculator: an amount in, whole ETF units per bucket out. */
function NewMoney({ plan, amount }: { plan: Plan; amount: number | null }) {
  return (
    <Panel
      flush
      className="h-full"
      title="Where should new money go?"
      subtitle="Split an amount across the buckets furthest below target, in whole units."
    >
      <form className="flex flex-wrap items-end gap-3 px-6 pb-6">
        <div className="w-full sm:w-60">
          <label htmlFor="amount" className="label">Amount to invest (₹)</label>
          <input id="amount" name="amount" type="number" min="1" step="1" required defaultValue={amount ?? undefined} className="input" />
        </div>
        <button type="submit" className="btn">Split it</button>
      </form>

      {amount ? (
        <>
          <dl className="grid grid-cols-1 gap-px border-t border-zinc-800 bg-zinc-800 sm:grid-cols-3">
            <MiniStat label="To invest" value={<Amount value={amount} />} />
            <MiniStat label="Spent on whole units" value={<Amount value={plan.spent} />} />
            <MiniStat
              label="Left over"
              value={<Amount value={plan.leftover} />}
              sub={plan.leftover >= 1 ? "after rounding to whole units" : undefined}
            />
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-y border-zinc-800 text-right">
                <tr>
                  <th className="th text-left">Bucket</th>
                  <th className="th text-left">Buy</th>
                  <th className="th">Units</th>
                  <th className="th">Price</th>
                  <th className="th">Cost</th>
                  <th className="th">Mix after</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {plan.rows.map((r) => {
                  const buying = r.spend > 0;
                  return (
                    <tr key={r.key} className={`hover:bg-zinc-800/40 ${buying ? "" : "text-zinc-500"}`}>
                      <td className="td text-left">
                        <span className="flex items-center gap-2.5">
                          <span
                            className="size-2.5 shrink-0 rounded-[3px]"
                            style={{ background: colorOf(r.key), opacity: buying ? 1 : 0.4 }}
                          />
                          {r.label}
                        </span>
                      </td>
                      <td className="td text-left">
                        {!buying ? (
                          r.add > 0 && r.symbol ? `Less than one unit of ${splitSymbol(r.symbol).ticker}` : "Nothing"
                        ) : r.symbol ? (
                          <>
                            <span className="font-medium text-zinc-50">{splitSymbol(r.symbol).ticker}</span>
                            {r.name && <div className="text-xs text-zinc-500">{r.name}</div>}
                          </>
                        ) : (
                          "Stocks of your choice"
                        )}
                      </td>
                      <td className="td text-right">{r.symbol && buying ? r.units : DASH}</td>
                      <td className="td text-right">{r.symbol && buying ? money(r.price) : DASH}</td>
                      <td className={`td text-right font-medium ${buying ? "text-zinc-50" : ""}`}>{buying ? money(r.spend) : DASH}</td>
                      <td className="td text-right">
                        <span className="text-xs text-zinc-500">{r.pct.toFixed(1)}% → </span>
                        {r.pctAfter.toFixed(1)}% <span className="text-xs text-zinc-500">/ {r.targetPct}%</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-zinc-800">
                <tr>
                  <td className="td text-left font-medium" colSpan={4}>
                    Total
                    {plan.leftover >= 1 && (
                      <span className="font-normal text-zinc-500"> · {money(plan.leftover)} left over after rounding to whole units</span>
                    )}
                  </td>
                  <td className="td text-right font-semibold text-zinc-50">{money(plan.spent)}</td>
                  <td className="td" />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      ) : (
        <div className="border-t border-zinc-800 px-6 py-10 text-center text-sm text-zinc-500">
          Enter an amount to see what to buy in each bucket.
        </div>
      )}
      <Footnote>
        New money goes first to the buckets furthest below target. It buys more of what you already hold in a bucket, or
        a common low-cost ETF if you hold nothing there. Prices are the latest quotes. Nothing is sold.
      </Footnote>
    </Panel>
  );
}

/** How the portfolio has moved with the rupee, and how the planned purchase would change that. */
function RupeeExposure({ rupee, total, amount }: { rupee: Plan["rupee"]; total: number; amount: number | null }) {
  if (rupee.nowPct === null) return null;
  const hedged = Math.abs(rupee.nowPct) < 0.2;
  const max = Math.max(...rupee.buckets.map((b) => Math.abs(b.pctPoints)), 0.01);
  return (
    <Panel title="Rupee exposure" subtitle="Per 1% weakening of the rupee against the dollar">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-3xl font-medium tracking-tight text-zinc-50 tabular-nums">{pctPoints(rupee.nowPct)}</span>
        <span className={`text-sm tabular-nums ${tone(rupee.nowPct)}`}>{signedMoney((rupee.nowPct / 100) * total)}</span>
      </div>
      <p className="mt-3 text-sm text-zinc-400">
        When the rupee has weakened 1% against the dollar, your portfolio has moved about{" "}
        <span className="text-zinc-200 tabular-nums">{pctPoints(rupee.nowPct)}</span> (
        {signedMoney((rupee.nowPct / 100) * total)}).{" "}
        {hedged
          ? "Gold gains and equity losses roughly cancel out, so a falling rupee barely moves the total."
          : rupee.nowPct > 0
            ? "You gain when the rupee falls, mostly through gold."
            : "You lose when the rupee falls, mostly through Indian equities."}
      </p>

      {rupee.buckets.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px]" style={{ background: "var(--color-emerald-400)" }} />
              Gains when the rupee falls
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px]" style={{ background: "var(--color-rose-400)" }} />
              Loses
            </span>
          </div>
          <ul className="space-y-0.5">
            {rupee.buckets.map((b) => {
              const width = (Math.abs(b.pctPoints) / max) * 50;
              const up = b.pctPoints >= 0;
              return (
                <li
                  key={b.key}
                  tabIndex={0}
                  aria-label={`${b.label}: ${pctPoints(b.pctPoints)} per 1% fall in the rupee`}
                  className="group relative grid grid-cols-[6.5rem_minmax(0,1fr)_3.75rem] items-center gap-3 rounded-lg px-1 py-1.5 outline-none hover:bg-zinc-800/40 focus-visible:bg-zinc-800/60"
                >
                  <span className="truncate text-xs text-zinc-300" title={b.label}>
                    {b.label}
                  </span>
                  <span className="relative h-3">
                    <span className="absolute -inset-y-1 left-1/2 w-px bg-zinc-600" />
                    <span
                      className={`absolute inset-y-0 ${up ? "left-1/2 rounded-r-[4px]" : "right-1/2 rounded-l-[4px]"}`}
                      style={{ width: `${width}%`, background: up ? "var(--color-emerald-400)" : "var(--color-rose-400)" }}
                    />
                  </span>
                  <span className="text-right text-xs text-zinc-300 tabular-nums">{pctPoints(b.pctPoints)}</span>
                  <Tip>
                    <span className="block font-semibold text-zinc-50 tabular-nums">{pctPoints(b.pctPoints)}</span>
                    <span className="text-zinc-400">{b.label} · per 1% fall in the rupee</span>
                  </Tip>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {amount && rupee.afterPct !== null && (
        <div className="mt-5 flex flex-wrap items-baseline justify-between gap-2 rounded-2xl bg-zinc-950 px-4 py-3 text-sm">
          <span className="text-zinc-400">After the purchase</span>
          <span className="text-zinc-50 tabular-nums">
            {pctPoints(rupee.afterPct)} <span className="text-xs text-zinc-500">per 1% fall in the rupee</span>
          </span>
        </div>
      )}

      <p className="mt-5 border-t border-zinc-800 pt-4 text-xs text-zinc-500">
        Measured on weekly moves over 2 years. These links are loose (most correlations 0.2–0.4), so read them as
        tendencies.
        {rupee.unmeasured.length > 0 &&
          ` Not enough history for ${rupee.unmeasured.map((s) => splitSymbol(s).ticker).join(", ")}, counted as 0.`}
      </p>
    </Panel>
  );
}

/** Current weight as a bar in the bucket colour, with a tick at the target. */
function Bar({ now, target, color }: { now: number; target: number; color: string }) {
  return (
    <div className="relative h-2.5 w-40 rounded-[4px] bg-zinc-800" title={`${now.toFixed(1)}% now, ${target}% target`}>
      <div className="h-2.5 rounded-r-[4px]" style={{ width: `${Math.min(100, now)}%`, background: color }} />
      <div className="absolute -top-1 h-[18px] w-0.5 rounded-full bg-zinc-50" style={{ left: `${Math.min(100, target)}%` }} />
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="bg-zinc-900 px-6 py-4">
      <dt className="text-xs text-zinc-400">{label}</dt>
      <dd className="mt-1 text-xl font-medium tracking-tight text-zinc-50 tabular-nums">{value}</dd>
      {sub && <dd className="text-xs text-zinc-500">{sub}</dd>}
    </div>
  );
}

function Footnote({ children }: { children: ReactNode }) {
  return <p className="border-t border-zinc-800 px-6 py-4 text-xs text-zinc-500">{children}</p>;
}

/** A hover/focus tooltip for the row it sits in (the row needs `group relative`). */
function Tip({ children }: { children: ReactNode }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-xl border border-zinc-700/60 bg-zinc-800 px-3 py-2 text-left text-xs whitespace-nowrap shadow-xl group-hover:block group-focus-visible:block"
    >
      {children}
    </span>
  );
}

/** Percentage points with a sign, e.g. "+29.1 pts". */
function pts(n: number) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)} pts`;
}
