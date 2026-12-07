import { Suspense } from "react";
import { io } from "next/cache";
import { readHoldingRefs } from "@/lib/data";
import { date as formatDate, pctPoints, splitSymbol, tone } from "@/lib/format";
import { getDriverProfiles, type StoredProfile } from "@/lib/insights";
import { BIG_MOVE_Z } from "@/lib/insights/drivers";
import { CAUSES, causeSummary, readResearch, type MoveResearch } from "@/lib/insights/research";

export default function InsightsPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Insights</h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-500 dark:text-zinc-400">
          What has driven each holding over the last 3 years: which market, sector, commodity and currency moves it
          follows, how much is company-specific, and what was behind its unusual days, with what happened next.
        </p>
      </div>
      <Suspense fallback={<div className="card h-96 animate-pulse" />}>
        <Profiles />
      </Suspense>
    </div>
  );
}

async function Profiles() {
  await io();
  const holdings = readHoldingRefs();
  const profiles = await getDriverProfiles(holdings.map((h) => h.symbol));
  const ordered = holdings
    .map((h) => ({ ...h, profile: profiles.get(h.symbol) }))
    .sort((a, b) => (a.profile?.idiosyncraticPct ?? 0) - (b.profile?.idiosyncraticPct ?? 0));

  return (
    <div className="space-y-6">
      {ordered.map(({ symbol, name, profile }) =>
        profile ? (
          <HoldingInsight key={symbol} name={name} profile={profile} research={readResearch(symbol)} />
        ) : (
          <div key={symbol} className="card p-5 text-sm text-zinc-500">
            {splitSymbol(symbol).ticker}: not enough price history to analyse.
          </div>
        ),
      )}
    </div>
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

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {ticker} <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400">{name}</span>
        </h2>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          {formatDate(profile.from)} – {formatDate(profile.to)} · {profile.days} trading days
        </span>
      </div>
      {profile.proxyReason && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Note: {profile.proxyReason}.</p>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        <Stat label="3-year return" value={pctPoints(s.totalReturnPct, 0)} sub={`${pctPoints(s.cagrPct, 1)} a year`} toneOf={s.totalReturnPct} />
        <Stat label="Volatility" value={`${s.annualVolPct.toFixed(0)}% / yr`} sub={s.annualVolPct > 35 ? "very high" : s.annualVolPct > 20 ? "high" : "moderate"} />
        <Stat label="Worst fall from a peak" value={pctPoints(s.maxDrawdownPct, 0)} toneOf={s.maxDrawdownPct} />
        <Stat label="Up days" value={`${s.upDaysPct.toFixed(0)}%`} />
      </dl>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="label">What drives it</h3>
          <div className="mb-2 flex h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <div className="bg-zinc-600 dark:bg-zinc-300" style={{ width: `${explained}%` }} />
          </div>
          <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
            {explained}% of daily moves explained by these drivers; {100 - explained}% is company-specific news or noise.
          </p>
          <ul className="space-y-1 text-sm">
            {profile.model.factors.map((f) => (
              <li key={f.key}>{sensitivity(f.label, f.beta, ticker)}.</li>
            ))}
            {profile.model.factors.length === 0 && <li>No market factor explains it meaningfully.</li>}
          </ul>
        </div>
        <div>
          <h3 className="label">Closest relationships</h3>
          <ul className="space-y-1 text-sm tabular-nums">
            {profile.factors.slice(0, 5).map((f) => (
              <li key={f.key} className="flex justify-between gap-4">
                <span className="text-zinc-600 dark:text-zinc-300">{f.label}</span>
                <span>{f.correlation >= 0 ? "+" : ""}{f.correlation.toFixed(2)} correlation</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {summary.length > 0 && (
        <div className="mt-6">
          <h3 className="label">Unusual days by cause</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
                <tr>
                  <th className="th text-left">Cause</th>
                  <th className="th">Days</th>
                  <th className="th">Avg move</th>
                  <th className="th" title="Positive: kept moving the same way. Negative: reversed.">Next 5 days</th>
                  <th className="th" title="Positive: kept moving the same way. Negative: reversed.">Next 20 days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-right dark:divide-zinc-800">
                {summary.map((g) => (
                  <tr key={g.cause}>
                    <td className="td text-left">{g.label}</td>
                    <td className="td">{g.count} <span className="text-xs text-zinc-400">({g.upMoves}▲ {g.count - g.upMoves}▼)</span></td>
                    <td className="td">±{g.avgAbsMovePct.toFixed(1)}%</td>
                    <td className={`td ${tone(g.followThrough5Pct)}`}>{followLabel(g.followThrough5Pct)}</td>
                    <td className={`td ${tone(g.followThrough20Pct)}`}>{followLabel(g.followThrough20Pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            &quot;Continued&quot; means the price kept moving in the direction of the unusual day; &quot;reversed&quot; means it gave some back.
            Small samples: treat as tendencies, not rules.
          </p>
        </div>
      )}

      <details className="mt-5 text-sm">
        <summary className="cursor-pointer text-zinc-600 dark:text-zinc-300">
          {moves.length} unusual days (moves beyond {BIG_MOVE_Z} standard deviations of what its drivers explain)
          {research.length > 0 ? ` · ${research.length} researched` : " · not researched yet"}
        </summary>
        <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
          {moves.map((m) => {
            const r = researched.get(m.date);
            return (
              <li key={m.date} className="py-2.5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 tabular-nums">
                  <span className="w-24 font-medium">{formatDate(m.date)}</span>
                  <span className={tone(m.returnPct)}>{pctPoints(m.returnPct, 1)}</span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    drivers explained {pctPoints(m.explainedPct, 1)} · next 5d {pctPoints(m.after.d5, 1)} · next 20d {pctPoints(m.after.d20, 1)}
                  </span>
                  {r && <span className="rounded bg-zinc-100 px-1.5 text-xs dark:bg-zinc-800">{CAUSES[r.cause]}</span>}
                </div>
                {r && (
                  <p className="mt-1 pl-0 text-zinc-600 sm:pl-27 dark:text-zinc-300">
                    {r.summary}
                    {r.confidence !== "high" && <span className="text-xs text-zinc-400"> ({r.confidence} confidence)</span>}
                    {r.sources.map((u, i) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer" className="ml-1.5 text-xs underline">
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
    </section>
  );
}

function followLabel(n: number | null) {
  if (n === null) return "—";
  if (Math.abs(n) < 0.5) return `flat (${pctPoints(n, 1)})`;
  return `${n > 0 ? "continued" : "reversed"} ${pctPoints(n, 1)}`;
}

function Stat({ label, value, sub, toneOf }: { label: string; value: string; sub?: string; toneOf?: number }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className={`mt-0.5 font-semibold tabular-nums ${toneOf !== undefined ? tone(toneOf) : ""}`}>{value}</dd>
      {sub && <dd className="text-xs text-zinc-500 dark:text-zinc-400">{sub}</dd>}
    </div>
  );
}
