import { Suspense, type ReactNode } from "react";
import { io } from "next/cache";
import { readHoldingRefs } from "@/lib/data";
import { date as formatDate, pctPoints, splitSymbol, tone } from "@/lib/format";
import { getDriverProfiles, type StoredProfile } from "@/lib/insights";
import { BIG_MOVE_Z } from "@/lib/insights/drivers";
import { CAUSES, causeSummary, readResearch, type MoveResearch } from "@/lib/insights/research";
import { Chip, PageHeader, Panel, StatTile } from "@/components/ui";
import {
  DirectionLegend,
  DivergingBars,
  ExplainedChart,
  ExplainedLegend,
  ExplainedMeter,
} from "@/components/insights-charts";

export default function InsightsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Insights"
        subtitle="What has driven each holding over the last 3 years: which market, sector, commodity and currency moves it follows, how much is company-specific, and what was behind its unusual days, with what happened next."
      />
      <Suspense fallback={<InsightsSkeleton />}>
        <Profiles />
      </Suspense>
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card h-72 animate-pulse lg:col-span-2" />
        <div className="card h-72 animate-pulse" />
      </div>
      <div className="card h-96 animate-pulse" />
    </div>
  );
}

async function Profiles() {
  await io();
  const holdings = readHoldingRefs();
  const profiles = await getDriverProfiles(holdings.map((h) => h.symbol));
  const ordered = holdings
    .map((h) => ({ ...h, profile: profiles.get(h.symbol), research: profiles.has(h.symbol) ? readResearch(h.symbol) : [] }))
    .sort((a, b) => (a.profile?.idiosyncraticPct ?? 0) - (b.profile?.idiosyncraticPct ?? 0));
  const analysed = ordered.filter((h): h is typeof h & { profile: StoredProfile } => h.profile !== undefined);

  if (holdings.length === 0) {
    return (
      <div className="card px-6 py-16 text-center text-sm text-zinc-500">No holdings to analyse yet.</div>
    );
  }

  return (
    <>
      {analysed.length > 0 && <Summary analysed={analysed} missing={ordered.length - analysed.length} />}
      <div className="space-y-6">
        {ordered.map(({ symbol, name, profile, research }) =>
          profile ? (
            <HoldingInsight key={symbol} name={name} profile={profile} research={research} />
          ) : (
            <div key={symbol} className="card p-6 text-sm text-zinc-500">
              <span className="font-medium text-zinc-300">{splitSymbol(symbol).ticker}</span>: not enough price history to
              analyse.
            </div>
          ),
        )}
      </div>
    </>
  );
}

/** The page's point in five seconds: how much of each holding the market explains, plus the totals. */
function Summary({
  analysed,
  missing,
}: {
  analysed: { symbol: string; profile: StoredProfile; research: MoveResearch[] }[];
  missing: number;
}) {
  const unusual = analysed.reduce((s, h) => s + h.profile.bigMoves.length, 0);
  const researched = analysed.reduce((s, h) => s + h.research.length, 0);
  const mostOwn = analysed.at(-1)!;
  // Matches the rounded "explained" figure shown in the chart, so the two always add up to 100.
  const ownPct = 100 - Math.round(mostOwn.profile.model.r2 * 100);

  return (
    <section className="grid gap-6 lg:grid-cols-3">
      <Panel
        className="lg:col-span-2"
        title="How much the drivers explain"
        subtitle="Share of each holding's daily moves explained by its market, sector, commodity and currency drivers"
        action={<ExplainedLegend />}
      >
        <ExplainedChart
          rows={analysed.map((h) => ({ ticker: splitSymbol(h.symbol).ticker, explained: Math.round(h.profile.model.r2 * 100) }))}
        />
      </Panel>
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
        <StatTile
          label="Holdings analysed"
          value={analysed.length}
          sub={missing > 0 ? `${missing} without enough price history` : "Daily prices over the last 3 years"}
        />
        <StatTile
          label="Unusual days"
          value={unusual}
          sub={researched > 0 ? `${researched} researched` : "Not researched yet"}
        />
        <StatTile
          label="Most company-specific"
          value={splitSymbol(mostOwn.symbol).ticker}
          sub={`${ownPct}% of its daily moves not explained by its drivers`}
        />
      </div>
    </section>
  );
}

function sensitivity(label: string, beta: number, ticker: string) {
  const overnight = label.endsWith(", overnight");
  const base = overnight ? label.replace(", overnight", "") : label;
  const move = `${Math.abs(beta).toFixed(2)}% ${beta >= 0 ? "in the same direction" : "the opposite way"}`;
  return overnight
    ? `When ${base} moved 1% overnight, ${ticker} typically moved ${move} the next Indian session`
    : `When ${base} moves 1%, ${ticker} typically moves ${move}`;
}

function HoldingInsight({ name, profile, research }: { name: string | null; profile: StoredProfile; research: MoveResearch[] }) {
  const ticker = splitSymbol(profile.symbol).ticker;
  const s = profile.stats;
  const explained = Math.round(profile.model.r2 * 100);
  const summary = causeSummary(profile, research);
  const researched = new Map(research.map((r) => [r.date, r]));
  const moves = [...profile.bigMoves].reverse();
  const betaTop = Math.max(...profile.model.factors.map((f) => Math.abs(f.beta)), 0);
  const betaMax = Math.max(0.5, Math.ceil(betaTop * 2) / 2);
  const closest = profile.factors.slice(0, 5);

  return (
    <div id={ticker} className="scroll-mt-6">
      <Panel
        flush
        title={
          <>
            {ticker} <span className="text-sm font-normal text-zinc-500">{name}</span>
          </>
        }
        subtitle={`${formatDate(profile.from)} – ${formatDate(profile.to)} · ${profile.days} trading days`}
        action={
          <Chip tone="outline" title="Share of daily moves explained by its drivers">
            {explained}% explained
          </Chip>
        }
      >
        {profile.proxyReason && <p className="-mt-2 px-6 pb-4 text-xs text-amber-300">Note: {profile.proxyReason}.</p>}

        <dl className="grid grid-cols-2 gap-px border-y border-zinc-800 bg-zinc-800 sm:grid-cols-4">
          <Stat label="3-year return" value={pctPoints(s.totalReturnPct, 0)} sub={`${pctPoints(s.cagrPct, 1)} a year`} toneOf={s.totalReturnPct} />
          <Stat
            label="Volatility"
            value={`${s.annualVolPct.toFixed(0)}% / yr`}
            sub={s.annualVolPct > 35 ? "very high" : s.annualVolPct > 20 ? "high" : "moderate"}
          />
          <Stat label="Worst fall from a peak" value={pctPoints(s.maxDrawdownPct, 0)} toneOf={s.maxDrawdownPct} />
          <Stat label="Up days" value={`${s.upDaysPct.toFixed(0)}%`} />
        </dl>

        <div className="grid gap-8 p-6 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-zinc-50">What drives it</h3>
            <div className="mt-3">
              <ExplainedMeter explained={explained} />
              <div className="mt-1.5 flex justify-between gap-3 text-xs tabular-nums">
                <span className="text-zinc-300">{explained}% explained</span>
                <span className="text-zinc-500">{100 - explained}% company-specific</span>
              </div>
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              {explained}% of daily moves explained by these drivers; {100 - explained}% is company-specific news or noise.
              The unexplained part is typically ±{profile.model.residualVolPct.toFixed(1)}% on a day (one standard deviation).
            </p>

            {profile.model.factors.length > 0 ? (
              <div className="mt-5">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs text-zinc-400">Typical move per 1% move in each driver</span>
                  <DirectionLegend />
                </div>
                <DivergingBars
                  max={betaMax}
                  tick={(n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}%`}
                  rows={profile.model.factors.map((f) => ({
                    key: f.key,
                    label: f.label,
                    value: f.beta,
                    valueText: pctPoints(f.beta),
                    tipValue: `${pctPoints(f.beta)} per 1%`,
                    tipLabel: `${sensitivity(f.label, f.beta, ticker)}.`,
                  }))}
                />
              </div>
            ) : null}
            <ul className="mt-4 space-y-1.5 text-sm text-zinc-300">
              {profile.model.factors.map((f) => (
                <li key={f.key}>{sensitivity(f.label, f.beta, ticker)}.</li>
              ))}
              {profile.model.factors.length === 0 && <li>No market factor explains it meaningfully.</li>}
            </ul>
          </div>

          <div className="min-w-0">
            <h3 className="text-sm font-medium text-zinc-50">Closest relationships</h3>
            <div className="mt-3 mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs text-zinc-400">Correlation of daily moves, from −1 to +1</span>
              <DirectionLegend />
            </div>
            <DivergingBars
              max={1}
              tick={(n) => (n > 0 ? "+1" : n < 0 ? "−1" : "0")}
              rows={closest.map((f) => {
                const text = `${f.correlation >= 0 ? "+" : ""}${f.correlation.toFixed(2)}`;
                return {
                  key: f.key,
                  label: f.label,
                  value: f.correlation,
                  valueText: text,
                  tipValue: `${text} correlation`,
                  tipLabel: f.label,
                };
              })}
            />
          </div>
        </div>

        {summary.length > 0 && (
          <div className="border-t border-zinc-800">
            <h3 className="px-6 pt-5 pb-2 text-sm font-medium text-zinc-50">Unusual days by cause</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead className="border-b border-zinc-800 text-right">
                  <tr>
                    <th className="th text-left">Cause</th>
                    <th className="th">Days</th>
                    <th className="th">Avg move</th>
                    <th className="th" title="Positive: kept moving the same way. Negative: reversed.">Next 5 days</th>
                    <th className="th" title="Positive: kept moving the same way. Negative: reversed.">Next 20 days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70 text-right">
                  {summary.map((g) => (
                    <tr key={g.cause} className="hover:bg-zinc-800/40">
                      <td className="td text-left text-zinc-50">{g.label}</td>
                      <td className="td">
                        {g.count}{" "}
                        <span className="text-xs text-zinc-500">
                          ({g.upMoves}▲ {g.count - g.upMoves}▼)
                        </span>
                      </td>
                      <td className="td">±{g.avgAbsMovePct.toFixed(1)}%</td>
                      <td className={`td ${tone(g.followThrough5Pct)}`}>{followLabel(g.followThrough5Pct)}</td>
                      <td className={`td ${tone(g.followThrough20Pct)}`}>{followLabel(g.followThrough20Pct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-zinc-800 px-6 py-4 text-xs text-zinc-500">
              &quot;Continued&quot; means the price kept moving in the direction of the unusual day; &quot;reversed&quot; means
              it gave some back. Small samples: treat as tendencies, not rules.
            </p>
          </div>
        )}

        <details className="group/days border-t border-zinc-800 text-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 text-zinc-300 hover:bg-zinc-800/40 [&::-webkit-details-marker]:hidden">
            <span>
              {moves.length} unusual days (moves beyond {BIG_MOVE_Z} standard deviations of what its drivers explain)
              {research.length > 0 ? ` · ${research.length} researched` : " · not researched yet"}
            </span>
            <span aria-hidden className="shrink-0 text-zinc-500 transition-transform group-open/days:rotate-180">
              ▾
            </span>
          </summary>
          <ul className="divide-y divide-zinc-800/70 border-t border-zinc-800">
            {moves.map((m) => {
              const r = researched.get(m.date);
              return (
                <li key={m.date} className="px-6 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
                    <span className="w-24 font-medium text-zinc-50">{formatDate(m.date)}</span>
                    <span className={tone(m.returnPct)}>{pctPoints(m.returnPct, 1)}</span>
                    <span className="text-xs text-zinc-500">
                      drivers explained {pctPoints(m.explainedPct, 1)} · next 5d {pctPoints(m.after.d5, 1)} · next 20d{" "}
                      {pctPoints(m.after.d20, 1)}
                    </span>
                    {r && <Chip>{CAUSES[r.cause]}</Chip>}
                  </div>
                  {r && (
                    <p className="mt-1.5 pl-0 text-zinc-300 sm:pl-27">
                      {r.summary}
                      {r.confidence !== "high" && <span className="text-xs text-zinc-500"> ({r.confidence} confidence)</span>}
                      {r.sources.map((u, i) => (
                        <a key={u} href={u} target="_blank" rel="noreferrer" className="ml-1.5 text-xs text-zinc-400 underline hover:text-zinc-200">
                          [{i + 1}]
                        </a>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      </Panel>
    </div>
  );
}

function followLabel(n: number | null) {
  if (n === null) return "—";
  if (Math.abs(n) < 0.5) return `flat (${pctPoints(n, 1)})`;
  return `${n > 0 ? "continued" : "reversed"} ${pctPoints(n, 1)}`;
}

function Stat({ label, value, sub, toneOf }: { label: string; value: ReactNode; sub?: string; toneOf?: number }) {
  return (
    <div className="bg-zinc-900 px-6 py-4">
      <dt className="text-xs text-zinc-400">{label}</dt>
      <dd className={`mt-1 text-xl font-medium tracking-tight tabular-nums ${toneOf !== undefined ? tone(toneOf) : "text-zinc-50"}`}>
        {value}
      </dd>
      {sub && <dd className="text-xs text-zinc-500">{sub}</dd>}
    </div>
  );
}
