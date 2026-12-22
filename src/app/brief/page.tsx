import Link from "next/link";
import { Suspense } from "react";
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
import { DASH, date as formatDate, pctPoints, signedMoney, splitSymbol, tone } from "@/lib/format";
import { GROWW_APPROVE_URL } from "@/lib/groww";

const MOOD: Record<Mood, { label: string; className: string }> = {
  bullish: { label: "Bullish", className: "bg-emerald-600 text-white" },
  mildly_bullish: { label: "Mildly bullish", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  neutral: { label: "Neutral", className: "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200" },
  mildly_bearish: { label: "Mildly bearish", className: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300" },
  bearish: { label: "Bearish", className: "bg-rose-600 text-white" },
};

const OUTLOOK = { up: "▲", flat: "■", down: "▼" } as const;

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

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_16rem]">
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Morning brief</h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              {formatDate(shownDate)}
              {brief && ` · generated ${timeIst(brief.createdAt)}`}
              {brief?.data.analysis.marketOpen && " · after market open"}
            </p>
          </div>
          {isToday && (
            <div className="flex gap-2">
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
            </div>
          )}
        </div>

        {saved && madeBeforeCues(saved) && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            Made at {timeIst(saved.createdAt)}, before Asian markets opened and pre-market news such as GIFT Nifty was
            out, so it rests on the previous night&apos;s overseas cues.
            {isToday && beforeOpen && " The scheduled morning run replaces it with one made from the morning's data."}
          </p>
        )}

        {saved?.update && (
          <p className="rounded-lg border border-zinc-200 px-4 py-2 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
            {showUpdate ? (
              <>
                Updated at {timeIst(saved.update.createdAt)}, after the market opened. The {timeIst(saved.createdAt)}{" "}
                prediction is the one graded after the close.{" "}
                <Link href={viewHref(true)} className="underline">See the {timeIst(saved.createdAt)} prediction</Link>
              </>
            ) : (
              <>
                The {timeIst(saved.createdAt)} prediction, graded after the close.{" "}
                <Link href={viewHref(false)} className="underline">See the {timeIst(saved.update.createdAt)} update</Link>
              </>
            )}
          </p>
        )}

        {brief ? (
          <BriefBody brief={brief} />
        ) : (
          <div className="card px-6 py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
            {isToday
              ? "No brief yet today. Generate one to see the market outlook and what it means for your holdings."
              : "No brief was generated on this day."}
          </div>
        )}
      </div>

      <aside className="space-y-4">
        <div className="card p-4">
          <h2 className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Track record</h2>
          {scorecard.graded > 0 ? (
            <>
              <div className="mt-1 text-2xl font-semibold tabular-nums">
                {Math.round(scorecard.hitRate! * 100)}%
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {scorecard.hits} of {scorecard.graded} direction calls right
                {scorecard.rangeHitRate !== null &&
                  ` · close inside range ${Math.round(scorecard.rangeHitRate * 100)}% of days`}
              </p>
            </>
          ) : (
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Calls are graded after each close. A coin flip scores about 33–50%, so judge it after a few weeks.
            </p>
          )}
          <Link href="/brief/track" className="mt-2 inline-block text-xs text-zinc-500 underline dark:text-zinc-400">
            Full track record
          </Link>
        </div>

        {history.length > 0 && (
          <div className="card divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {history.map((b) => (
              <Link
                key={b.date}
                href={b.date === today ? "/brief" : `/brief?date=${b.date}`}
                className={`flex items-center justify-between gap-2 px-4 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 ${
                  b.date === shownDate ? "font-semibold" : ""
                }`}
              >
                <span className="tabular-nums">{formatDate(b.date)}</span>
                <span className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  {b.verdict ? MOOD[b.verdict.mood].label : "No verdict"}
                  <ResultMark brief={b} />
                </span>
              </Link>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function ResultMark({ brief }: { brief: Brief }) {
  const o = brief.outcome;
  if (!o) return <span title="Not graded yet">·</span>;
  if (o.closed) return <span title="Market closed">–</span>;
  if (o.moodHit === null) return null;
  return o.moodHit ? (
    <span className="text-emerald-600 dark:text-emerald-400" title="Direction right">✓</span>
  ) : (
    <span className="text-rose-600 dark:text-rose-400" title="Direction wrong">✗</span>
  );
}

function BriefBody({ brief }: { brief: Brief }) {
  const { analysis, readings, missing, headlines } = brief.data;
  const v = brief.verdict;
  const n = analysis.nifty;
  const verdictBySymbol = new Map(v?.holdings.map((h) => [h.symbol, h]) ?? []);
  const byId = new Map(headlines.map((h) => [h.id, h]));
  const picked = v?.headlines.flatMap((p) => (byId.has(p.id) ? [{ ...byId.get(p.id)!, why: p.why }] : [])) ?? [];
  const pickedIds = new Set(picked.map((h) => h.id));
  const otherHoldingNews = headlines.filter((h) => h.symbols.length > 0 && !pickedIds.has(h.id)).slice(0, 5);
  const gradedHoldings = brief.outcome && !brief.outcome.closed ? brief.outcome.holdings : undefined;
  const graded = Boolean(gradedHoldings?.length);
  const gradedBySymbol = new Map(gradedHoldings?.map((h) => [h.symbol, h]) ?? []);

  return (
    <>
      {brief.outcome && !brief.outcome.closed && (
        <div className="card flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 text-sm">
          <span className="font-medium">How it went</span>
          <span>
            Nifty closed <span className={tone(brief.outcome.changePct)}>{pctPoints(brief.outcome.changePct)}</span> (
            {brief.outcome.direction})
          </span>
          <span>Opened {pctPoints(brief.outcome.openGapPct)}</span>
          {brief.outcome.moodHit !== null && (
            <span className={brief.outcome.moodHit ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>
              {brief.outcome.moodHit ? "✓ Direction right" : "✗ Direction wrong"}
            </span>
          )}
          {brief.outcome.portfolio && (
            <span>
              Portfolio <span className={tone(brief.outcome.portfolio.actualPct)}>{pctPoints(brief.outcome.portfolio.actualPct)}</span>{" "}
              <span className="text-zinc-500 dark:text-zinc-400">
                (estimated {pctPoints(brief.outcome.portfolio.estPct)}
                {brief.outcome.portfolio.gradedPct !== undefined && (
                  <span title="Index ETFs at their index's official open, stocks at 09:20, and gold and silver at the close: what each estimate predicts">
                    , graded against {pctPoints(brief.outcome.portfolio.gradedPct)}
                  </span>
                )}
                )
              </span>
            </span>
          )}
        </div>
      )}

      <HoldingsFreshness brief={brief} />

      {/* Verdict */}
      <section className="card p-5">
        {v ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className={`rounded-full px-3 py-1 text-sm font-semibold ${MOOD[v.mood].className}`}>
                {MOOD[v.mood].label}
              </span>
              <span className="text-sm text-zinc-500 dark:text-zinc-400">
                {Math.round(v.confidence * 100)}% confidence
              </span>
            </div>
            <p className="mt-3 text-lg font-medium leading-snug">{v.headline}</p>
          </>
        ) : (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            The AI verdict wasn&apos;t available{brief.verdictError ? `: ${brief.verdictError}` : "."} The numbers below
            are still current.
          </p>
        )}

        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
          <Metric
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
            label="Likely range today"
            value={n.range ? `${n.range.low.toFixed(0)} – ${n.range.high.toFixed(0)}` : DASH}
            sub={n.dailyMovePct ? `±${n.dailyMovePct.toFixed(2)}% from India VIX` : undefined}
          />
          <Metric
            label="India VIX"
            value={n.vix?.toFixed(2) ?? DASH}
            sub={n.vixRegime ? `${n.vixRegime[0].toUpperCase()}${n.vixRegime.slice(1)} market` : undefined}
          />
        </dl>

        {v && (
          <div className="mt-5 grid gap-4 border-t border-zinc-100 pt-4 text-sm sm:grid-cols-2 dark:border-zinc-800">
            <div>
              <h3 className="label">Why</h3>
              <ul className="list-disc space-y-1 pl-4">
                {v.drivers.map((d) => <li key={d}>{d}</li>)}
              </ul>
            </div>
            <div>
              <h3 className="label">What would change this</h3>
              <p>{v.watch}</p>
            </div>
          </div>
        )}
      </section>

      {/* Action */}
      {v && (
        <section
          className={`rounded-xl border p-4 text-sm ${
            v.action.needed
              ? "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
              : "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
          }`}
        >
          <p className="font-semibold">{v.action.needed ? "Worth a look" : "No action needed"}</p>
          <p className="mt-1">{v.action.text}</p>
          {v.worthKnowing.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-4 opacity-90">
              {v.worthKnowing.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
        </section>
      )}

      {/* Upcoming events */}
      {brief.data.events && brief.data.events.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Coming up this week</h2>
            <Link href="/events" className="text-xs text-zinc-500 underline dark:text-zinc-400">All events</Link>
          </div>
          <div className="card">
            <EventList events={brief.data.events} today={brief.date} compact />
          </div>
        </section>
      )}

      {/* Portfolio impact */}
      {analysis.portfolio.holdings.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Your portfolio today</h2>
            <span className={`text-sm tabular-nums ${tone(analysis.portfolio.estRs)}`}>
              {analysis.marketOpen ? "So far" : "Estimated"}: {signedMoney(analysis.portfolio.estRs)} (
              {pctPoints(analysis.portfolio.estPct)})
            </span>
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
                <tr>
                  <th className="th text-left">Holding</th>
                  <th className="th">Weight</th>
                  <th className="th">Exp. move</th>
                  {graded && <th className="th">Actual</th>}
                  <th className="th">≈ ₹</th>
                  <th className="th">vs avg cost</th>
                  <th className="th text-left">Signal · {HORIZON_DAYS}d</th>
                  <th className="th text-left">Outlook</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {analysis.portfolio.holdings.map((h) => {
                  const call = verdictBySymbol.get(h.symbol);
                  const result = gradedBySymbol.get(h.symbol);
                  return (
                    <tr key={h.symbol} className="align-top">
                      <td className="td min-w-36 max-w-52 text-left whitespace-normal">
                        <div className="font-medium">{splitSymbol(h.symbol).ticker}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">{h.driverLabel}</div>
                      </td>
                      <td className="td text-right">{(h.weight * 100).toFixed(1)}%</td>
                      <td className={`td text-right ${tone(h.estPct)}`}>
                        {pctPoints(h.estPct)}
                        {h.estRange && (
                          <div
                            className="text-[11px] text-zinc-500 dark:text-zinc-400"
                            title={
                              h.driver === "stock"
                                ? "Typical range once its own news is allowed for (1 standard deviation)"
                                : "Typical range once the metal's moves during Indian hours are allowed for (1 standard deviation)"
                            }
                          >
                            {h.estRange.low.toFixed(1)} to {h.estRange.high.toFixed(1)}%
                          </div>
                        )}
                        {!analysis.marketOpen && (
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {predictionBasis(h.driver) === "open" ? "at the open" : "by the close"}
                          </div>
                        )}
                      </td>
                      {graded && (
                        <td className={`td text-right ${tone(result && gradedPct(result))}`}>
                          {pctPoints(result && gradedPct(result))}
                          {result?.outlookHit != null && (
                            <span className={`ml-1 ${result.outlookHit ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                              {result.outlookHit ? "✓" : "✗"}
                            </span>
                          )}
                          {result?.basis === "open" && (
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">close {pctPoints(result.actualPct)}</div>
                          )}
                        </td>
                      )}
                      <td className={`td text-right ${tone(h.estRs)}`}>{signedMoney(h.estRs)}</td>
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
                            <span className="text-zinc-600 dark:text-zinc-300">{call.note}</span>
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
        </section>
      )}

      {/* Headlines */}
      {(picked.length > 0 || otherHoldingNews.length > 0 || !v) && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Headlines</h2>
          <div className="card divide-y divide-zinc-100 dark:divide-zinc-800">
            {(v ? [...picked, ...otherHoldingNews] : headlines.slice(0, 10)).map((h) => (
              <a key={h.id} href={h.link} target="_blank" rel="noreferrer" className="block px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                <div className="text-sm font-medium">{h.title}</div>
                <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  {h.source} · {timeIst(h.publishedAt)}
                  {h.symbols.length > 0 && ` · ${h.symbols.map((s) => splitSymbol(s).ticker).join(", ")}`}
                </div>
                {"why" in h && <div className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">{h.why as string}</div>}
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Big picture */}
      <section className="card p-5 text-sm">
        <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Bigger picture</h2>
        {v && <p className="mt-2">{v.bigPicture}</p>}
        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Metric label="Nifty vs 200-day avg" value={n.aboveDma200 === null ? DASH : n.aboveDma200 ? "Above" : "Below"} sub={n.dma200 ? n.dma200.toFixed(0) : undefined} />
          <Metric label="From 52-week high" value={pctPoints(n.from52wHighPct, 1)} />
          <Metric label="Nifty, 1 month" value={pctPoints(n.monthReturnPct, 1)} />
          <Metric
            label="Gold / silver in ₹, 1 month"
            value={`${pctPoints(analysis.commodities.goldInrMonthPct, 1)} / ${pctPoints(analysis.commodities.silverInrMonthPct, 1)}`}
          />
        </dl>
      </section>

      {/* Raw readings */}
      <section>
        <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Global cues</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {["India", "US", "Asia", "Macro"].map((group) => (
            <div key={group} className="card p-4">
              <h3 className="label">{group}</h3>
              <ul className="space-y-1.5 text-sm tabular-nums">
                {readings
                  .filter((r) => r.group === group)
                  .map((r) => (
                    <li key={r.key} className="flex justify-between gap-2" title={`Last trade ${r.tradeDate}`}>
                      <span className="truncate text-zinc-600 dark:text-zinc-300">{r.label}</span>
                      <span className={tone(r.changePct)}>{pctPoints(r.changePct)}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          <GapExplainer analysis={analysis} /> Range is ±1 day of India VIX (about 2 days in 3 close inside it).
          &quot;Up&quot;/&quot;down&quot; days mean Nifty closed more than {FLAT_BAND_PCT}% from the previous close.
          {missing.length > 0 && ` Unavailable: ${missing.join(", ")}.`}
          {brief.data.costUsd !== null &&
            ` Claude Code usage for this brief: $${brief.data.costUsd.toFixed(3)} notional (counts toward your plan, not billed).`}
        </p>
      </section>
    </>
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
        <div className="max-w-48 text-[11px] text-zinc-500 dark:text-zinc-400">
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
    <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
      Holdings {holdingsAsOf ? `last synced from Groww ${timeIst(holdingsAsOf)}` : "were never synced from Groww"}
      {holdingsError ? `, and today's sync failed (${holdingsError})` : ""}. If you traded since then, this brief
      used old holdings.{" "}
      <a href={GROWW_APPROVE_URL} target="_blank" rel="noreferrer" className="underline">
        Approve today&apos;s API access
      </a>
      , then regenerate.
    </p>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
      {sub && <dd className="text-xs text-zinc-500 dark:text-zinc-400">{sub}</dd>}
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
      <div className="h-10 w-64 rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="card h-56" />
      <div className="card h-40" />
    </div>
  );
}
