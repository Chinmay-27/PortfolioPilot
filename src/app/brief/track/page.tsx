import Link from "next/link";
import { Suspense } from "react";
import { getTrackRecord } from "@/lib/brief";
import type { GapEstimator } from "@/lib/brief/store";
import { PageHeader, Panel, Notice, StatTile } from "@/components/ui";
import { MissBar, TrackChart, type TrackDay } from "@/components/track-chart";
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
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <Link href="/brief" className="hover:text-zinc-100">
            ← Morning brief
          </Link>
        }
        title="Track record"
        subtitle="Every brief is graded after the close against what Nifty and your holdings actually did."
      />
      <Suspense fallback={<TrackSkeleton />}>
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
      <div className="card px-6 py-16 text-center text-sm text-zinc-500">
        No graded briefs yet. Each brief is graded once its trading day has closed.
      </div>
    );
  }
  const bestGap = Math.min(...ESTIMATORS.flatMap((e) => (t.gap[e.key].maePct !== null ? [t.gap[e.key].maePct!] : [])));
  const worstGap = Math.max(0, ...ESTIMATORS.flatMap((e) => (t.gap[e.key].maePct !== null ? [t.gap[e.key].maePct!] : [])));

  // Oldest first for the chart; the same numbers as the day-by-day table.
  const chartDays: TrackDay[] = [...t.days].reverse().flatMap((b) => {
    const o = b.outcome?.closed === false ? b.outcome : null;
    if (!o) return [];
    const p = o.portfolio;
    return [
      {
        date: b.date,
        open: { est: b.data.analysis.nifty.gapPct ?? null, actual: o.openGapPct },
        portfolio: {
          est: p?.estPct ?? null,
          actual: p ? ((p.gradedPct !== undefined ? p.gradedPct : p.actualPct) ?? null) : null,
        },
      },
    ];
  });
  const hasBySymbol = t.holdings.bySymbol.length > 0;

  return (
    <>
      {t.days.length < MIN_DAYS && (
        <Notice tone="neutral">
          {t.days.length} graded {t.days.length === 1 ? "day" : "days"} so far. Treat these numbers as anecdotes until
          there are at least {MIN_DAYS}.
        </Notice>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile label="Direction calls right" value={rateText(t.mood)} sub={`of ${t.mood.n} days · coin flip ≈ 33–50%`} />
        <StatTile label="Open inside expected range" value={rateText(t.openInRange)} sub={`of ${t.openInRange.n} days`} />
        <StatTile label="Close inside VIX range" value={rateText(t.closeInRange)} sub={`of ${t.closeInRange.n} days · expect ≈ 68%`} />
        <StatTile label="Holding outlooks right" value={rateText(t.holdings.outlook)} sub={`of ${t.holdings.outlook.n} calls`} />
        <StatTile
          label="Portfolio estimate, typical miss"
          value={t.portfolio.maePct === null ? DASH : `${t.portfolio.maePct.toFixed(2)} pts`}
          sub={`over ${t.portfolio.n} days`}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        {chartDays.length > 0 && (
          <Panel
            title="Estimate vs actual"
            subtitle="Each graded day, in % from the previous close. Every value is in the day-by-day table below."
            className={hasBySymbol ? "lg:col-span-2" : "lg:col-span-3"}
          >
            <TrackChart days={chartDays} />
          </Panel>
        )}

        {hasBySymbol && (
          <Panel flush title="By holding" subtitle="How each holding's outlook and estimate did" className={chartDays.length > 0 ? "" : "lg:col-span-3"}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead className="border-y border-zinc-800 text-right">
                  <tr>
                    <th className="th text-left">Holding</th>
                    <th className="th">Outlook right</th>
                    <th className="th">Calls</th>
                    <th className="th">Typical miss</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {t.holdings.bySymbol.map((h) => (
                    <tr key={h.symbol} className="transition-colors hover:bg-zinc-800/40">
                      <td className="td text-left font-medium text-zinc-50">{splitSymbol(h.symbol).ticker}</td>
                      <td className="td text-right">{rateText(h.outlook)}</td>
                      <td className="td text-right text-zinc-400">{h.outlook.n}</td>
                      <td className="td text-right">{h.maePct === null ? DASH : `${h.maePct.toFixed(2)} pts`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>

      <Panel
        flush
        title="Which opening estimate works"
        subtitle={
          <>
            Average miss between each estimate of Nifty&apos;s opening move and the actual open, in percentage points.
            Lower is better; an estimate that can&apos;t beat &ldquo;always flat&rdquo; isn&apos;t adding anything.
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-y border-zinc-800 text-right">
              <tr>
                <th className="th text-left">Estimate</th>
                <th className="th">Days</th>
                <th className="th">Typical miss</th>
                <th className="th text-left">
                  <span className="sr-only">Typical miss, as a bar</span>
                </th>
                <th className="th text-left">How it works</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {ESTIMATORS.map((e) => {
                const g = t.gap[e.key];
                const best = g.maePct !== null && g.maePct === bestGap;
                return (
                  <tr key={e.key} className="transition-colors hover:bg-zinc-800/40">
                    <td className="td text-left">
                      <span className={best ? "font-medium text-zinc-50" : "text-zinc-200"}>{e.label}</span>
                      {best && (
                        <span className="ml-2 rounded-full bg-lime px-2 py-0.5 text-[11px] font-semibold text-ink">Best</span>
                      )}
                    </td>
                    <td className="td text-right text-zinc-400">{g.n}</td>
                    <td className={`td text-right ${best ? "font-semibold text-emerald-400" : ""}`}>
                      {g.maePct === null ? DASH : `${g.maePct.toFixed(2)} pts`}
                    </td>
                    <td className="td">{g.maePct !== null && <MissBar label={e.label} value={g.maePct} max={worstGap} />}</td>
                    <td className="td text-left whitespace-normal text-zinc-500">{e.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel flush title="Day by day" subtitle="Each graded brief; open a date to see that morning's brief">
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-y border-zinc-800 text-right">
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
            <tbody className="divide-y divide-zinc-800/70">
              {t.days.map((b) => {
                const o = b.outcome?.closed === false ? b.outcome : null;
                if (!o) return null;
                const calls = o.holdings?.filter((h) => h.outlookHit !== null) ?? [];
                return (
                  <tr key={b.date} className="transition-colors hover:bg-zinc-800/40">
                    <td className="td text-left">
                      <Link href={`/brief?date=${b.date}`} className="text-zinc-100 underline decoration-zinc-700 hover:decoration-zinc-400">
                        {formatDate(b.date)}
                      </Link>
                    </td>
                    <td className="td text-left">
                      {b.verdict ? moodText(b.verdict.mood) : DASH} <Mark hit={o.moodHit} />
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
      </Panel>
    </>
  );
}

function moodText(mood: string) {
  const text = mood.replace("_", " ");
  return text[0].toUpperCase() + text.slice(1);
}

function Mark({ hit }: { hit: boolean | null }) {
  if (hit === null) return <span className="text-zinc-500">–</span>;
  return hit ? (
    <span className="text-emerald-400" title="Right">✓</span>
  ) : (
    <span className="text-rose-400" title="Wrong">✗</span>
  );
}

function TrackSkeleton() {
  return (
    <div className="animate-pulse space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="card h-28" />
        ))}
      </div>
      <div className="card h-80" />
    </div>
  );
}
