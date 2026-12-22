import Link from "next/link";
import { Suspense } from "react";
import { getTrackRecord } from "@/lib/brief";
import type { GapEstimator } from "@/lib/brief/store";
import { DASH, date as formatDate, pctPoints, splitSymbol, tone } from "@/lib/format";

const ESTIMATORS: { key: GapEstimator; label: string; note: string }[] = [
  { key: "used", label: "What the brief used", note: "GIFT Nifty when the news reported it, else the fitted factor" },
  { key: "gift", label: "GIFT Nifty from news", note: "Only days when a number was reported" },
  { key: "fitted", label: "Fitted factor", note: "Refitted weekly on 2 years of history" },
  { key: "rule", label: "Old 0.5 rule", note: "0.5 × average of US futures and Asia" },
  { key: "zero", label: "Always guess flat", note: "The baseline to beat" },
];

/** Below this many graded days, percentages say more about luck than skill. */
const MIN_DAYS = 20;

export default function TrackPage() {
  return (
    <div className="space-y-8">
      <div>
        <Link href="/brief" className="text-xs text-zinc-500 underline dark:text-zinc-400">Morning brief</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Track record</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Every brief is graded after the close against what Nifty and your holdings actually did.
        </p>
      </div>
      <Suspense fallback={<div className="card h-64 animate-pulse" />}>
        <TrackView />
      </Suspense>
    </div>
  );
}

function rateText(r: { n: number; rate: number | null }) {
  return r.rate === null ? DASH : `${Math.round(r.rate * 100)}%`;
}

async function TrackView() {
  const t = await getTrackRecord();
  if (t.days.length === 0) {
    return (
      <div className="card px-6 py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
        No graded briefs yet. Each brief is graded once its trading day has closed.
      </div>
    );
  }
  const bestGap = Math.min(...ESTIMATORS.flatMap((e) => (t.gap[e.key].maePct !== null ? [t.gap[e.key].maePct!] : [])));

  return (
    <>
      {t.days.length < MIN_DAYS && (
        <p className="rounded-lg border border-zinc-200 px-4 py-2 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
          {t.days.length} graded {t.days.length === 1 ? "day" : "days"} so far. Treat these numbers as anecdotes until
          there are at least {MIN_DAYS}.
        </p>
      )}

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label="Direction calls right" value={rateText(t.mood)} sub={`of ${t.mood.n} days · coin flip ≈ 33–50%`} />
        <Tile label="Open inside expected range" value={rateText(t.openInRange)} sub={`of ${t.openInRange.n} days`} />
        <Tile label="Close inside VIX range" value={rateText(t.closeInRange)} sub={`of ${t.closeInRange.n} days · expect ≈ 68%`} />
        <Tile label="Holding outlooks right" value={rateText(t.holdings.outlook)} sub={`of ${t.holdings.outlook.n} calls`} />
        <Tile
          label="Portfolio estimate, typical miss"
          value={t.portfolio.maePct === null ? DASH : `${t.portfolio.maePct.toFixed(2)} pts`}
          sub={`over ${t.portfolio.n} days`}
        />
      </dl>

      <section>
        <h2 className="mb-1 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Which opening estimate works</h2>
        <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
          Average miss between each estimate of Nifty&apos;s opening move and the actual open, in percentage points.
          Lower is better; an estimate that can&apos;t beat &ldquo;always flat&rdquo; isn&apos;t adding anything.
        </p>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
              <tr>
                <th className="th text-left">Estimate</th>
                <th className="th">Days</th>
                <th className="th">Typical miss</th>
                <th className="th text-left">How it works</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {ESTIMATORS.map((e) => {
                const g = t.gap[e.key];
                const best = g.maePct !== null && g.maePct === bestGap;
                return (
                  <tr key={e.key}>
                    <td className={`td text-left ${best ? "font-semibold" : ""}`}>{e.label}</td>
                    <td className="td text-right">{g.n}</td>
                    <td className={`td text-right ${best ? "font-semibold text-emerald-600 dark:text-emerald-400" : ""}`}>
                      {g.maePct === null ? DASH : `${g.maePct.toFixed(2)} pts`}
                    </td>
                    <td className="td text-left whitespace-normal text-zinc-500 dark:text-zinc-400">{e.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {t.holdings.bySymbol.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">By holding</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
                <tr>
                  <th className="th text-left">Holding</th>
                  <th className="th">Outlook right</th>
                  <th className="th">Calls</th>
                  <th className="th">Typical miss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {t.holdings.bySymbol.map((h) => (
                  <tr key={h.symbol}>
                    <td className="td text-left font-medium">{splitSymbol(h.symbol).ticker}</td>
                    <td className="td text-right">{rateText(h.outlook)}</td>
                    <td className="td text-right">{h.outlook.n}</td>
                    <td className="td text-right">{h.maePct === null ? DASH : `${h.maePct.toFixed(2)} pts`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Day by day</h2>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
              <tr>
                <th className="th text-left">Date</th>
                <th className="th text-left">Call</th>
                <th className="th">Nifty</th>
                <th className="th">Open: est / actual</th>
                <th className="th">Close in range</th>
                <th className="th">Portfolio: est / actual</th>
                <th className="th">Holdings right</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {t.days.map((b) => {
                const o = b.outcome?.closed === false ? b.outcome : null;
                if (!o) return null;
                const calls = o.holdings?.filter((h) => h.outlookHit !== null) ?? [];
                return (
                  <tr key={b.date}>
                    <td className="td text-left">
                      <Link href={`/brief?date=${b.date}`} className="underline decoration-zinc-300 dark:decoration-zinc-700">
                        {formatDate(b.date)}
                      </Link>
                    </td>
                    <td className="td text-left">
                      {b.verdict ? b.verdict.mood.replace("_", " ") : DASH} <Mark hit={o.moodHit} />
                    </td>
                    <td className={`td text-right ${tone(o.changePct)}`}>{pctPoints(o.changePct)}</td>
                    <td className="td text-right">
                      {pctPoints(b.data.analysis.nifty.gapPct)} / {pctPoints(o.openGapPct)} <Mark hit={o.openInExpectedRange} />
                    </td>
                    <td className="td text-right"><Mark hit={o.closeInVixRange} /></td>
                    <td className="td text-right">
                      {o.portfolio
                        ? `${pctPoints(o.portfolio.estPct)} / ${pctPoints(o.portfolio.gradedPct !== undefined ? o.portfolio.gradedPct : o.portfolio.actualPct)}`
                        : DASH}
                    </td>
                    <td className="td text-right">
                      {calls.length ? `${calls.filter((h) => h.outlookHit).length} of ${calls.length}` : DASH}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card p-4">
      <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
      <dd className="text-xs text-zinc-500 dark:text-zinc-400">{sub}</dd>
    </div>
  );
}

function Mark({ hit }: { hit: boolean | null }) {
  if (hit === null) return <span className="text-zinc-400">–</span>;
  return hit ? (
    <span className="text-emerald-600 dark:text-emerald-400" title="Right">✓</span>
  ) : (
    <span className="text-rose-600 dark:text-rose-400" title="Wrong">✗</span>
  );
}
