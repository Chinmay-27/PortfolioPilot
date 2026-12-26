import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { generateBrief, retryBriefVerdict } from "@/app/actions";
import { LongActionButton } from "@/components/long-action-button";
import { getBriefPage } from "@/lib/brief";
import type { Brief } from "@/lib/brief/store";
import { FLAT_BAND_PCT, gradedPct, madeBeforeCues } from "@/lib/brief/store";
import { predictionBasis } from "@/lib/brief/analysis";
import type { Mood, Verdict } from "@/lib/brief/verdict";
import { HORIZON_DAYS, signalLabel, type HoldingSignal } from "@/lib/signals";
import { SignalBadge } from "@/components/signal-badge";
import { EventList } from "@/components/event-list";
import { PageHeader, Panel, Notice } from "@/components/ui";
import { Amount, DeltaChip } from "@/components/figures";
import { MoveBar, MoveLegend, OpenRangeStrip } from "@/components/brief-charts";
import { DASH, date as formatDate, pctPoints, splitSymbol, tone } from "@/lib/format";
import { GROWW_APPROVE_URL } from "@/lib/groww";

const MOOD: Record<Mood, { label: string; className: string }> = {
  bullish: { label: "Bullish", className: "bg-lime text-ink" },
  mildly_bullish: { label: "Mildly bullish", className: "bg-emerald-950 text-emerald-300" },
  neutral: { label: "Neutral", className: "bg-zinc-800 text-zinc-200" },
  mildly_bearish: { label: "Mildly bearish", className: "bg-rose-950 text-rose-300" },
  bearish: { label: "Bearish", className: "bg-rose-400 text-ink" },
};

const OUTLOOK = { up: "▲", flat: "■", down: "▼" } as const;

const HIT = "text-emerald-400";
const MISS = "text-rose-400";

export default function BriefPage({ searchParams }: PageProps<"/brief">) {
  return (
    <Suspense fallback={<BriefSkeleton />}>
      <BriefView searchParams={searchParams} />
    </Suspense>
  );
}

async function BriefView({ searchParams }: { searchParams: PageProps<"/brief">["searchParams"] }) {
  const { date, view } = await searchParams;
  const requested = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
  const { today, beforeOpen, brief: saved, history, scorecard } = await getBriefPage(requested);
  const shownDate = requested ?? today;
  const isToday = shownDate === today;
  // After-open regenerations are shown by default; the pre-market prediction stays one click away.
  const showUpdate = Boolean(saved?.update) && view !== "morning";
  const brief = saved && showUpdate ? { ...saved, ...saved.update!, outcome: null } : saved;
  const viewHref = (morning: boolean) => {
    const params = new URLSearchParams({ ...(requested ? { date: requested } : {}), ...(morning ? { view: "morning" } : {}) });
    return params.size ? `/brief?${params}` : "/brief";
  };

  const aside = (
    <aside className="flex min-w-0 flex-col gap-6">
      <div className="card p-6">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm text-zinc-400">Track record</h2>
          <Link href="/brief/track" className="text-xs text-zinc-400 hover:text-zinc-100">
            Full track record →
          </Link>
        </div>
        {scorecard.graded > 0 ? (
          <>
            <div className="mt-2 text-3xl font-medium tracking-tight text-zinc-50 tabular-nums">
              {Math.round(scorecard.hitRate! * 100)}%
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              {scorecard.hits} of {scorecard.graded} direction calls right
              {scorecard.rangeHitRate !== null &&
                ` · close inside range ${Math.round(scorecard.rangeHitRate * 100)}% of days`}
            </p>
            <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-zinc-800" aria-hidden>
              <div className="rounded-full bg-lilac" style={{ width: `${scorecard.hitRate! * 100}%` }} />
            </div>
          </>
        ) : (
          <p className="mt-2 text-xs text-zinc-500">
            Calls are graded after each close. A coin flip scores about 33–50%, so judge it after a few weeks.
          </p>
        )}
      </div>

      {history.length > 0 && (
        <Panel flush title="Past briefs" subtitle="Each day's call, graded after the close">
          <nav aria-label="Past briefs" className="max-h-96 overflow-y-auto border-t border-zinc-800 lg:max-h-[30rem]">
            <ul className="divide-y divide-zinc-800/70 text-sm">
              {history.map((b) => {
                const current = b.date === shownDate;
                return (
                  <li key={b.date}>
                    <Link
                      href={b.date === today ? "/brief" : `/brief?date=${b.date}`}
                      aria-current={current ? "page" : undefined}
                      className={`flex items-center justify-between gap-2 px-6 py-2.5 transition-colors hover:bg-zinc-800/40 ${
                        current ? "bg-zinc-800/60 font-medium text-zinc-50" : "text-zinc-300"
                      }`}
                    >
                      <span className="tabular-nums">{formatDate(b.date)}</span>
                      <span className="flex items-center gap-2 text-xs">
                        {b.verdict ? (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${MOOD[b.verdict.mood].className}`}>
                            {MOOD[b.verdict.mood].label}
                          </span>
                        ) : (
                          <span className="text-zinc-500">No verdict</span>
                        )}
                        <span className="w-3 text-center text-zinc-500">
                          <ResultMark brief={b} />
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </Panel>
      )}
    </aside>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Morning brief"
        subtitle={
          <>
            {formatDate(shownDate)}
            {brief && ` · generated ${timeIst(brief.createdAt)}`}
            {brief?.data.analysis.marketOpen && " · after market open"}
          </>
        }
        actions={
          isToday && (
            <>
              {saved && !saved.verdict && !showUpdate && (
                <LongActionButton
                  action={retryBriefVerdict}
                  label="Retry verdict"
                  hint="Asking Claude again with the numbers saved at the time. Usually under 30 seconds."
                  variant="ghost"
                />
              )}
              <LongActionButton
                action={generateBrief}
                label={brief ? "Regenerate" : "Generate today's brief"}
                hint="Fetching markets and news, then asking Claude. Usually under a minute."
              />
            </>
          )
        }
      />

      {saved && madeBeforeCues(saved) && (
        <Notice>
          Made at {timeIst(saved.createdAt)}, before Asian markets opened and pre-market news such as GIFT Nifty was
          out, so it rests on the previous night&apos;s overseas cues.
          {isToday && beforeOpen && " The scheduled morning run replaces it with one made from the morning's data."}
        </Notice>
      )}

      {saved?.update && (
        <Notice tone="neutral">
          {showUpdate ? (
            <>
              Updated at {timeIst(saved.update.createdAt)}, after the market opened. The {timeIst(saved.createdAt)}{" "}
              prediction is the one graded after the close.{" "}
              <Link href={viewHref(true)} className="font-medium text-zinc-100 underline">
                See the {timeIst(saved.createdAt)} prediction
              </Link>
            </>
          ) : (
            <>
              The {timeIst(saved.createdAt)} prediction, graded after the close.{" "}
              <Link href={viewHref(false)} className="font-medium text-zinc-100 underline">
                See the {timeIst(saved.update.createdAt)} update
              </Link>
            </>
          )}
        </Notice>
      )}

      {brief ? (
        <BriefBody brief={brief} aside={aside} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="card flex min-w-0 items-center justify-center px-6 py-16 text-center text-sm text-zinc-500 lg:col-span-2">
            {isToday
              ? "No brief yet today. Generate one to see the market outlook and what it means for your holdings."
              : "No brief was generated on this day."}
          </div>
          {aside}
        </div>
      )}
    </div>
  );
}

function ResultMark({ brief }: { brief: Brief }) {
  const o = brief.outcome;
  if (!o) return <span title="Not graded yet">·</span>;
  if (o.closed) return <span title="Market closed">–</span>;
  if (o.moodHit === null) return null;
  return o.moodHit ? (
    <span className={HIT} title="Direction right">✓</span>
  ) : (
    <span className={MISS} title="Direction wrong">✗</span>
  );
}

function BriefBody({ brief, aside }: { brief: Brief; aside: ReactNode }) {
  const { analysis, readings, missing, headlines } = brief.data;
  const v = brief.verdict;
  const n = analysis.nifty;
  const verdictBySymbol = new Map(v?.holdings.map((h) => [h.symbol, h]) ?? []);
  const byId = new Map(headlines.map((h) => [h.id, h]));
  const picked = v?.headlines.flatMap((p) => (byId.has(p.id) ? [{ ...byId.get(p.id)!, why: p.why }] : [])) ?? [];
  const pickedIds = new Set(picked.map((h) => h.id));
  const otherHoldingNews = headlines.filter((h) => h.symbols.length > 0 && !pickedIds.has(h.id)).slice(0, 5);
  const outcome = brief.outcome && !brief.outcome.closed ? brief.outcome : null;
  const gradedHoldings = outcome?.holdings;
  const graded = Boolean(gradedHoldings?.length);
  const gradedBySymbol = new Map(gradedHoldings?.map((h) => [h.symbol, h]) ?? []);
  const showHeadlines = picked.length > 0 || otherHoldingNews.length > 0 || !v;
  const gapLabel = `Gap estimate (${n.gapSource === "gift" || n.gapSource === "gift-direction" ? "GIFT Nifty" : "rules"})`;
  const showStrip = !analysis.marketOpen && (Boolean(v) || n.gapPct !== null || outcome?.openGapPct != null);
  // One scale for every holding's bar, so the rows compare.
  const moveScale = Math.max(
    0.25,
    ...analysis.portfolio.holdings.flatMap((h) => {
      const r = gradedBySymbol.get(h.symbol);
      const actual = r ? gradedPct(r) : null;
      return [Math.abs(h.estPct ?? 0), Math.abs(actual ?? 0)];
    }),
  );

  return (
    <>
      <HoldingsFreshness brief={brief} />

      {outcome && (
        <Panel title="How it went" subtitle="Graded after the close against what Nifty and your holdings did">
          <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Metric
              label="Nifty closed"
              value={<span className={tone(outcome.changePct)}>{pctPoints(outcome.changePct)}</span>}
              sub={outcome.direction === "up" ? "An up day" : outcome.direction === "down" ? "A down day" : "A flat day"}
            />
            <Metric label="Opened" value={<span className={tone(outcome.openGapPct)}>{pctPoints(outcome.openGapPct)}</span>} />
            <Metric
              label="Direction call"
              value={
                outcome.moodHit === null ? (
                  DASH
                ) : (
                  <span className={outcome.moodHit ? HIT : MISS}>
                    {outcome.moodHit ? "✓ Direction right" : "✗ Direction wrong"}
                  </span>
                )
              }
            />
            <Metric
              label="Portfolio"
              value={
                outcome.portfolio ? (
                  <span className={tone(outcome.portfolio.actualPct)}>{pctPoints(outcome.portfolio.actualPct)}</span>
                ) : (
                  DASH
                )
              }
              sub={
                outcome.portfolio && (
                  <>
                    estimated {pctPoints(outcome.portfolio.estPct)}
                    {outcome.portfolio.gradedPct !== undefined && (
                      <span title="Index ETFs at their index's official open, stocks at 09:20, and gold and silver at the close: what each estimate predicts">
                        , graded against {pctPoints(outcome.portfolio.gradedPct)}
                      </span>
                    )}
                  </>
                )
              }
            />
          </dl>
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Verdict */}
        <section className="card min-w-0 p-6 lg:col-span-2">
          {v ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className={`rounded-full px-3.5 py-1 text-sm font-semibold ${MOOD[v.mood].className}`}>
                  {MOOD[v.mood].label}
                </span>
                <span className="text-sm text-zinc-400">{Math.round(v.confidence * 100)}% confidence</span>
              </div>
              <p className="mt-4 text-2xl leading-snug font-medium tracking-tight text-zinc-50">{v.headline}</p>
            </>
          ) : (
            <Notice>
              The AI verdict wasn&apos;t available{brief.verdictError ? `: ${brief.verdictError}` : "."} The numbers below
              are still current.
            </Notice>
          )}

          <dl className="mt-6 grid gap-3 sm:grid-cols-3">
            <Metric
              big
              label={analysis.marketOpen ? "Nifty today" : "Expected open"}
              value={
                v && !analysis.marketOpen
                  ? `${pctPoints(v.expectedOpenPct.low)} to ${pctPoints(v.expectedOpenPct.high)}`
                  : pctPoints(n.gapPct)
              }
              sub={
                n.expectedOpen
                  ? `≈ ${n.expectedOpen.toFixed(0)} (${n.gapSource === "gift" || n.gapSource === "gift-direction" ? "GIFT Nifty" : "rules"}: ${pctPoints(n.gapPct)})`
                  : undefined
              }
            />
            <Metric
              big
              label="Likely range today"
              value={n.range ? `${n.range.low.toFixed(0)} – ${n.range.high.toFixed(0)}` : DASH}
              sub={n.dailyMovePct ? `±${n.dailyMovePct.toFixed(2)}% from India VIX` : undefined}
            />
            <Metric
              big
              label="India VIX"
              value={n.vix?.toFixed(2) ?? DASH}
              sub={n.vixRegime ? `${n.vixRegime[0].toUpperCase()}${n.vixRegime.slice(1)} market` : undefined}
            />
          </dl>

          {showStrip && (
            <div className="mt-6">
              <h3 className="text-sm font-medium text-zinc-200">Nifty&apos;s opening move</h3>
              <p className="mt-0.5 mb-4 text-xs text-zinc-500">
                {v ? "The verdict's expected range and the gap estimate" : "The gap estimate"}
                {outcome?.openGapPct != null ? ", against where Nifty actually opened" : ""}, as a change from the last
                close.
              </p>
              <OpenRangeStrip
                range={v ? v.expectedOpenPct : null}
                estimate={n.gapPct}
                estimateLabel={gapLabel}
                actual={outcome?.openGapPct ?? null}
              />
            </div>
          )}

          {v && (
            <div className="mt-6 grid gap-6 border-t border-zinc-800 pt-6 text-sm sm:grid-cols-2">
              <div>
                <h3 className="mb-3 text-sm font-medium text-zinc-200">Why</h3>
                <Bullets items={v.drivers} />
              </div>
              <div>
                <h3 className="mb-3 text-sm font-medium text-zinc-200">What would change this</h3>
                <p className="leading-relaxed text-zinc-300">{v.watch}</p>
              </div>
            </div>
          )}
        </section>

        {aside}
      </div>

      {(v || (brief.data.events && brief.data.events.length > 0)) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Action */}
          {v && (
            <Panel
              title={
                <span className="flex items-center gap-2.5">
                  <span className={`size-2.5 rounded-full ${v.action.needed ? "bg-amber-400" : "bg-lime"}`} aria-hidden />
                  {v.action.needed ? "Worth a look" : "No action needed"}
                </span>
              }
              className={brief.data.events && brief.data.events.length > 0 ? "" : "lg:col-span-2"}
            >
              <p className="text-sm leading-relaxed text-zinc-200">{v.action.text}</p>
              {v.worthKnowing.length > 0 && (
                <div className="mt-5 border-t border-zinc-800 pt-5">
                  <h3 className="mb-3 text-sm font-medium text-zinc-400">Worth knowing</h3>
                  <Bullets items={v.worthKnowing} />
                </div>
              )}
            </Panel>
          )}

          {/* Upcoming events */}
          {brief.data.events && brief.data.events.length > 0 && (
            <Panel
              flush
              title="Coming up this week"
              subtitle="Events that could move your holdings"
              action={
                <Link href="/events" className="text-xs text-zinc-400 hover:text-zinc-100">
                  All events →
                </Link>
              }
              className={v ? "" : "lg:col-span-2"}
            >
              <div className="border-t border-zinc-800 px-2 pb-2">
                <EventList events={brief.data.events} today={brief.date} compact />
              </div>
            </Panel>
          )}
        </div>
      )}

      {/* Portfolio impact */}
      {analysis.portfolio.holdings.length > 0 && (
        <Panel
          flush
          title="Your portfolio today"
          subtitle={<MoveLegend graded={graded} />}
          action={
            <div className="text-right">
              <div className="text-xs text-zinc-500">{analysis.marketOpen ? "So far" : "Estimated"}</div>
              <div className="mt-1 flex items-center justify-end gap-2">
                <span className={`text-xl font-medium tabular-nums ${tone(analysis.portfolio.estRs)}`}>
                  <Amount value={analysis.portfolio.estRs} signed />
                </span>
                {analysis.portfolio.estPct !== null && <DeltaChip value={analysis.portfolio.estPct / 100} />}
              </div>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-y border-zinc-800 text-right">
                <tr>
                  <th className="th text-left">Holding</th>
                  <th className="th">Weight</th>
                  <th className="th text-center">{graded ? "Expected vs actual" : "Expected move"}</th>
                  <th className="th">Exp. move</th>
                  {graded && <th className="th">Actual</th>}
                  <th className="th">≈ ₹</th>
                  <th className="th">vs avg cost</th>
                  <th className="th text-left">Signal · {HORIZON_DAYS}d</th>
                  <th className="th text-left">Outlook</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {analysis.portfolio.holdings.map((h) => {
                  const call = verdictBySymbol.get(h.symbol);
                  const result = gradedBySymbol.get(h.symbol);
                  const basis = predictionBasis(h.driver) === "open" ? "at the open" : "by the close";
                  return (
                    <tr key={h.symbol} className="align-top transition-colors hover:bg-zinc-800/40">
                      <td className="td min-w-36 max-w-52 text-left whitespace-normal">
                        <div className="font-medium text-zinc-50">{splitSymbol(h.symbol).ticker}</div>
                        <div className="mt-0.5 text-xs text-zinc-500">{h.driverLabel}</div>
                      </td>
                      <td className="td text-right">{(h.weight * 100).toFixed(1)}%</td>
                      <td className="td">
                        <div className="flex justify-center">
                          <MoveBar
                            ticker={splitSymbol(h.symbol).ticker}
                            est={h.estPct}
                            basis={analysis.marketOpen ? null : basis}
                            actual={result ? gradedPct(result) : null}
                            hit={result?.outlookHit ?? null}
                            scale={moveScale}
                          />
                        </div>
                      </td>
                      <td className={`td text-right ${tone(h.estPct)}`}>
                        {pctPoints(h.estPct)}
                        {h.estRange && (
                          <div
                            className="text-[11px] text-zinc-500"
                            title={
                              h.driver === "stock"
                                ? "Typical range once its own news is allowed for (1 standard deviation)"
                                : "Typical range once the metal's moves during Indian hours are allowed for (1 standard deviation)"
                            }
                          >
                            {h.estRange.low.toFixed(1)} to {h.estRange.high.toFixed(1)}%
                          </div>
                        )}
                        {!analysis.marketOpen && <div className="text-[11px] text-zinc-500">{basis}</div>}
                      </td>
                      {graded && (
                        <td className={`td text-right ${tone(result && gradedPct(result))}`}>
                          {pctPoints(result && gradedPct(result))}
                          {result?.outlookHit != null && (
                            <span className={`ml-1 ${result.outlookHit ? HIT : MISS}`}>{result.outlookHit ? "✓" : "✗"}</span>
                          )}
                          {result?.basis === "open" && (
                            <div className="text-[11px] text-zinc-500">close {pctPoints(result.actualPct)}</div>
                          )}
                        </td>
                      )}
                      <td className={`td text-right ${tone(h.estRs)}`}>
                        <Amount value={h.estRs} signed />
                      </td>
                      <td className={`td text-right ${tone(h.vsAvgCostPct)}`}>{pctPoints(h.vsAvgCostPct, 1)}</td>
                      <td className="td text-left whitespace-normal">
                        <BriefSignal rules={brief.data.signals?.[h.symbol]} call={call} />
                      </td>
                      <td className="td min-w-52 max-w-80 text-left whitespace-normal">
                        {call ? (
                          <>
                            <span className={tone(call.outlook === "up" ? 1 : call.outlook === "down" ? -1 : 0)}>
                              {OUTLOOK[call.outlook]}
                            </span>{" "}
                            <span className="text-zinc-300">{call.note}</span>
                          </>
                        ) : (
                          DASH
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <div className={`grid gap-6 ${showHeadlines ? "lg:grid-cols-3" : ""}`}>
        {/* Headlines */}
        {showHeadlines && (
          <Panel
            flush
            title="Headlines"
            subtitle={v ? "Why each matters for your holdings" : "Latest market news"}
            className="lg:col-span-2"
          >
            <ul className="divide-y divide-zinc-800/70 border-t border-zinc-800">
              {(v ? [...picked, ...otherHoldingNews] : headlines.slice(0, 10)).map((h) => (
                <li key={h.id}>
                  <a
                    href={h.link}
                    target="_blank"
                    rel="noreferrer"
                    className="group block px-6 py-4 transition-colors hover:bg-zinc-800/40"
                  >
                    <div className="text-sm font-medium text-zinc-100">
                      {h.title}{" "}
                      <span className="text-zinc-500 transition-colors group-hover:text-zinc-300" aria-hidden>
                        ↗
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                      <span>
                        {h.source} · {timeIst(h.publishedAt)}
                      </span>
                      {h.symbols.map((s) => (
                        <span key={s} className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
                          {splitSymbol(s).ticker}
                        </span>
                      ))}
                    </div>
                    {"why" in h && <div className="mt-2 text-sm leading-relaxed text-zinc-400">{h.why as string}</div>}
                  </a>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {/* Big picture */}
        <Panel title="Bigger picture" subtitle="Nifty's trend and the metals over the past month">
          {v && <p className="mb-5 text-sm leading-relaxed text-zinc-300">{v.bigPicture}</p>}
          <dl className={`grid grid-cols-2 gap-3 ${showHeadlines ? "" : "sm:grid-cols-4"}`}>
            <Metric
              label="Nifty vs 200-day avg"
              value={n.aboveDma200 === null ? DASH : n.aboveDma200 ? "Above" : "Below"}
              sub={n.dma200 ? n.dma200.toFixed(0) : undefined}
            />
            <Metric
              label="From 52-week high"
              value={<span className={tone(n.from52wHighPct)}>{pctPoints(n.from52wHighPct, 1)}</span>}
            />
            <Metric
              label="Nifty, 1 month"
              value={<span className={tone(n.monthReturnPct)}>{pctPoints(n.monthReturnPct, 1)}</span>}
            />
            <Metric
              label="Gold / silver in ₹, 1 month"
              value={
                <>
                  <span className={tone(analysis.commodities.goldInrMonthPct)}>
                    {pctPoints(analysis.commodities.goldInrMonthPct, 1)}
                  </span>
                  <span className="text-zinc-500"> / </span>
                  <span className={tone(analysis.commodities.silverInrMonthPct)}>
                    {pctPoints(analysis.commodities.silverInrMonthPct, 1)}
                  </span>
                </>
              }
            />
          </dl>
        </Panel>
      </div>

      {/* Raw readings */}
      <Panel flush title="Global cues" subtitle="Each market's last session, as the brief saw it">
        <div className="grid gap-3 px-6 pb-6 sm:grid-cols-2 xl:grid-cols-4">
          {["India", "US", "Asia", "Macro"].map((group) => {
            const rows = readings.filter((r) => r.group === group);
            return (
              <div key={group} className="min-w-0 rounded-2xl border border-zinc-800 bg-zinc-950/40 p-4">
                <h3 className="mb-3 text-sm font-medium text-zinc-200">{group}</h3>
                {rows.length > 0 ? (
                  <ul className="space-y-2 text-sm">
                    {rows.map((r) => (
                      <li key={r.key} className="flex items-center justify-between gap-2" title={`Last trade ${r.tradeDate}`}>
                        <span className="truncate text-zinc-300">{r.label}</span>
                        <DeltaChip value={r.changePct / 100} title={`Last trade ${r.tradeDate}`} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-zinc-500">{DASH}</p>
                )}
              </div>
            );
          })}
        </div>
        <p className="border-t border-zinc-800 px-6 py-4 text-xs leading-relaxed text-zinc-500">
          <GapExplainer analysis={analysis} /> Range is ±1 day of India VIX (about 2 days in 3 close inside it).
          &quot;Up&quot;/&quot;down&quot; days mean Nifty closed more than {FLAT_BAND_PCT}% from the previous close.
          {missing.length > 0 && ` Unavailable: ${missing.join(", ")}.`}
          {brief.data.costUsd !== null &&
            ` Claude Code usage for this brief: $${brief.data.costUsd.toFixed(3)} notional (counts toward your plan, not billed).`}
        </p>
      </Panel>
    </>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2.5 text-sm leading-relaxed text-zinc-300">
      {items.map((d) => (
        <li key={d} className="flex gap-3">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-lilac" aria-hidden />
          <span>{d}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The rules signal, softened to Hold if Claude flagged news against acting on it.
 * Claude may only move a Buy or Sell to Hold; any other change is ignored.
 */
function BriefSignal({ rules, call }: { rules?: HoldingSignal; call?: Verdict["holdings"][number] }) {
  if (!rules) return DASH;
  const softened = call?.signal === "HOLD" && rules.signal !== "HOLD";
  const shown: HoldingSignal = softened ? { ...rules, signal: "HOLD", heldBack: call.signalNote || "Today's news" } : rules;
  return (
    <div className="space-y-0.5">
      <SignalBadge signal={shown} compact={softened} />
      {softened && (
        <div className="max-w-48 text-[11px] text-zinc-500">
          Rules: {signalLabel(rules.signal)}. Held because: {call.signalNote}
        </div>
      )}
    </div>
  );
}

/** How today's gap estimate was made, with the alternatives the track record compares. */
function GapExplainer({ analysis }: { analysis: Brief["data"]["analysis"] }) {
  const n = analysis.nifty;
  const g = analysis.globalCue;
  // Briefs made before the estimators were split only had the 0.5 rule.
  if (!n.gapSource) {
    return (
      <>
        Gap estimate = {g.beta} × average of US futures ({pctPoints(g.usFuturesPct)}) and Asia today (
        {pctPoints(g.asiaAvgPct)}).
      </>
    );
  }
  const model = g.gapModel;
  return (
    <>
      Gap estimate: {n.gapSourceLabel}
      {analysis.gift && <> (&ldquo;{analysis.gift.text}&rdquo;)</>}. Alternatives: fitted{" "}
      {pctPoints(n.gapEstimates.fitted)}
      {model.fitted && ` (factor ${model.factor} on the last US session ${pctPoints(g.usSessionPct)}${g.usFuturesSinceClosePct != null ? ` plus S&P futures since its close ${pctPoints(g.usFuturesSinceClosePct)}` : ""} and Asia's opening gap ${pctPoints(g.asiaOpenGapPct)}${model.rupeeFactor && g.rupeeOvernightPct != null ? `, minus ${model.rupeeFactor} × the rupee's overnight fall ${pctPoints(g.rupeeOvernightPct)}` : ""}; fitted on ${model.days} days, typical miss ${model.maePct?.toFixed(2)} points vs ${model.zeroMaePct?.toFixed(2)} for always guessing flat)`}
      , old rule {pctPoints(n.gapEstimates.rule)}.
    </>
  );
}

/** Warns when the holdings behind the brief may be out of date. */
function HoldingsFreshness({ brief }: { brief: Brief }) {
  const { holdingsAsOf, holdingsError } = brief.data;
  if (holdingsAsOf === undefined) return null;
  // A sync from before the previous session closed (15:30 IST) may miss that day's trades.
  const previousClose = Date.parse(`${brief.date}T15:30:00+05:30`) - 24 * 3_600_000;
  const stale = holdingsAsOf === null || holdingsAsOf < previousClose;
  if (!stale && !holdingsError) return null;
  return (
    <Notice>
      Holdings {holdingsAsOf ? `last synced from Groww ${timeIst(holdingsAsOf)}` : "were never synced from Groww"}
      {holdingsError ? `, and today's sync failed (${holdingsError})` : ""}. If you traded since then, this brief
      used old holdings.{" "}
      <a href={GROWW_APPROVE_URL} target="_blank" rel="noreferrer" className="font-medium underline">
        Approve today&apos;s API access
      </a>
      , then regenerate.
    </Notice>
  );
}

/** A labelled number on an inset tile. */
function Metric({ label, value, sub, big = false }: { label: string; value: ReactNode; sub?: ReactNode; big?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl border border-zinc-800 bg-zinc-950/40 px-4 py-3.5">
      <dt className="text-xs text-zinc-400">{label}</dt>
      <dd className={`mt-1.5 font-medium tracking-tight text-zinc-50 tabular-nums ${big ? "text-xl" : "text-lg"}`}>{value}</dd>
      {sub && <dd className="mt-0.5 text-xs text-zinc-500">{sub}</dd>}
    </div>
  );
}

function timeIst(ms: number) {
  return new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function BriefSkeleton() {
  return (
    <div className="animate-pulse space-y-6">
      <div className="h-10 w-64 rounded-full bg-zinc-800" />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card h-96 lg:col-span-2" />
        <div className="card h-96" />
      </div>
      <div className="card h-64" />
    </div>
  );
}
