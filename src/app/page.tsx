import Link from "next/link";
import { Suspense } from "react";
import { RefreshButton } from "@/components/refresh-button";
import { after } from "next/server";
import { getPortfolio, todayIso, type Holding } from "@/lib/data";
import { addDays, CATEGORIES, eventAffectsHolding, readUpcomingEvents, refreshEvents, type MarketEvent } from "@/lib/events";
import { EventList, eventDay } from "@/components/event-list";
import { GROWW_APPROVE_URL } from "@/lib/groww";
import { getSignals, HORIZON_DAYS, type HoldingSignal } from "@/lib/signals";
import { SignalBadge } from "@/components/signal-badge";
import { DASH, date as formatDate, money, percent, quantity, signedMoney, splitSymbol, tone } from "@/lib/format";

export default function DashboardPage() {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Live prices from Yahoo Finance (NSE/BSE, may be delayed).
          </p>
        </div>
        <RefreshButton />
      </div>
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard />
      </Suspense>
    </div>
  );
}

async function Dashboard() {
  const { holdings, closed, summary, broker, pricesAsOf, lastSessionDate, anyStale } = await getPortfolio();
  const signals = await getSignals(holdings);
  const today = todayIso();
  const events = readUpcomingEvents(undefined, today);
  const holdingRefs = holdings.map((h) => ({ symbol: h.symbol, name: h.name }));
  // Keep the events list fresh without slowing the page; refreshEvents runs at most once a day.
  after(() => refreshEvents(holdingRefs));
  const nextEvent = new Map(
    holdingRefs.flatMap((h) => {
      const e = events.find((ev) => ev.importance !== "low" && eventAffectsHolding(ev, h));
      return e ? [[h.symbol, e] as const] : [];
    }),
  );
  const soon = events.filter((e) => e.importance !== "low" && e.date <= addDays(today, 14)).slice(0, 5);
  const syncStatus = broker && <BrokerStatus broker={broker} />;

  if (holdings.length === 0 && closed.length === 0) {
    if (broker) {
      return (
        <>
          {syncStatus}
          {broker.active && (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">No holdings in your {broker.name} account.</p>
          )}
        </>
      );
    }
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-16 text-center">
        <h2 className="text-lg font-semibold">No holdings yet</h2>
        <p className="max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
          Add your Groww API key and secret to <code>.env</code> to sync your holdings.
        </p>
      </div>
    );
  }

  return (
    <>
      {syncStatus}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Current value" value={money(summary.currentValue)} sub={`Invested ${money(summary.invested)}`} />
        <Stat
          label="Unrealised P&L"
          value={signedMoney(summary.unrealized)}
          sub={percent(summary.unrealizedPct)}
          toneOf={summary.unrealized}
        />
        <Stat
          label={!lastSessionDate || lastSessionDate === today ? "Today's change" : `Change on ${formatDate(lastSessionDate)}`}
          value={signedMoney(summary.dayChange)}
          sub={percent(summary.dayChangePct)}
          toneOf={summary.dayChange}
        />
        <Stat
          label="XIRR"
          value={percent(summary.xirr)}
          sub={
            summary.missingHistory
              ? "Needs your order history"
              : summary.xirr === null
                ? "Needs 30+ days of history"
                : "Annualised, incl. dividends"
          }
          toneOf={summary.xirr}
        />
        <Stat label="Realised P&L" value={signedMoney(summary.realized)} toneOf={summary.realized} small />
        <Stat label="Dividends received" value={money(summary.dividends)} small />
        <Stat
          label="Total return"
          value={signedMoney(summary.totalReturn)}
          sub="Unrealised + realised + dividends"
          toneOf={summary.totalReturn}
          small
        />
        <Stat label="Holdings" value={String(holdings.length)} sub={pricesAsOf ? `Prices as of ${whenIst(pricesAsOf, today)}` : undefined} small />
      </section>

      {soon.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Coming up · next 2 weeks</h2>
            <Link href="/events" className="text-xs text-zinc-500 underline dark:text-zinc-400">All events</Link>
          </div>
          <div className="card">
            <EventList events={soon} today={today} compact />
          </div>
        </section>
      )}

      {anyStale && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          Some prices couldn&apos;t be refreshed and are showing the last known value.
        </p>
      )}

      {holdings.length > 0 && (
        <HoldingsTable
          holdings={holdings}
          signals={signals}
          nextEvent={nextEvent}
          today={today}
          fromBroker={Boolean(broker?.active)}
          missingHistory={summary.missingHistory}
        />
      )}

      {closed.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Closed positions</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
                <tr>
                  <th className="th text-left">Stock</th>
                  <th className="th">Realised P&amp;L</th>
                  <th className="th">Dividends</th>
                  <th className="th">XIRR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-right dark:divide-zinc-800">
                {closed.map((c) => (
                  <tr key={c.symbol}>
                    <td className="td text-left"><StockName symbol={c.symbol} name={c.name} /></td>
                    <td className={`td ${tone(c.realizedPnl)}`}>{signedMoney(c.realizedPnl)}</td>
                    <td className="td">{c.dividends ? money(c.dividends) : DASH}</td>
                    <td className={`td ${tone(c.xirr)}`}>{percent(c.xirr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function HoldingsTable({
  holdings,
  signals,
  nextEvent,
  today,
  fromBroker,
  missingHistory,
}: {
  holdings: Holding[];
  signals: Map<string, HoldingSignal>;
  nextEvent: Map<string, MarketEvent>;
  today: string;
  fromBroker: boolean;
  missingHistory: boolean;
}) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Holdings</h2>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
            <tr>
              <th className="th text-left">Stock</th>
              <th className="th">Qty</th>
              <th className="th">Avg cost</th>
              <th className="th">LTP</th>
              <th className="th">Day&apos;s change</th>
              <th className="th">Current / Invested</th>
              <th className="th">P&amp;L</th>
              <th className="th">Dividends</th>
              <th className="th">XIRR</th>
              <th className="th">Weight</th>
              <th className="th text-left" title={`Rules-based signal for the next ${HORIZON_DAYS} trading days`}>
                Signal · {HORIZON_DAYS}d
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-right dark:divide-zinc-800">
            {holdings.map((h) => (
              <tr key={h.symbol} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                <td className="td text-left">
                  <StockName symbol={h.symbol} name={h.name} />
                  {nextEvent.get(h.symbol) && <EventChip event={nextEvent.get(h.symbol)!} today={today} />}
                </td>
                <td className="td">{quantity(h.quantity)}</td>
                <td className="td">{money(h.avgCost)}</td>
                <td className="td">
                  {money(h.price)}
                  {h.stale && <span title="Last known price" className="ml-1 text-amber-500">•</span>}
                </td>
                <td className={`td ${tone(h.dayChange)}`}>
                  <div>{signedMoney(h.dayChange)}</div>
                  <div className="text-xs">{percent(h.dayChangePct)}</div>
                </td>
                <td className="td">
                  <div className="font-medium">{money(h.value)}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">{money(h.invested)}</div>
                </td>
                <td className={`td ${tone(h.unrealized)}`}>
                  <div>{signedMoney(h.unrealized)}</div>
                  <div className="text-xs">{percent(h.unrealizedPct)}</div>
                </td>
                <td className="td">{h.dividends ? money(h.dividends) : DASH}</td>
                <td
                  className={`td ${tone(h.xirr)}`}
                  title={h.hasHistory ? undefined : "No trade history for this stock, so XIRR can't be calculated"}
                >
                  {percent(h.xirr)}
                </td>
                <td className="td">{percent(h.weight, { signed: false })}</td>
                <td className="td text-left">
                  {signals.get(h.symbol) ? <SignalBadge signal={signals.get(h.symbol)!} /> : DASH}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        {fromBroker
          ? "Quantity and average cost as reported by Groww."
          : "Cost basis uses FIFO and includes brokerage/taxes."}{" "}
        {missingHistory ? (
          "XIRR needs the dated trades behind each holding, which Groww's API doesn't provide."
        ) : (
          "XIRR is shown once a position is at least 30 days old."
        )}{" "}
        Signals use trend and momentum rules, and only show Buy or Sell when that signal beat simply holding on the
        holding&apos;s own past {HORIZON_DAYS}-day returns; hover for the evidence. They are mechanical, not advice.
      </p>
    </section>
  );
}

function BrokerStatus({
  broker,
}: {
  broker: { name: string; active: boolean; syncedAt: number | null; lastError: string | null };
}) {
  if (broker.lastError) {
    return (
      <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
        <p className="font-medium">Couldn&apos;t sync with {broker.name}</p>
        <p className="mt-1">{broker.lastError}</p>
        <p className="mt-1">
          Groww needs API access approved once a day.{" "}
          <a href={GROWW_APPROVE_URL} target="_blank" rel="noreferrer" className="font-medium underline">
            Approve on Groww ↗
          </a>{" "}
          then click Refresh.
          {broker.syncedAt && ` Showing holdings from ${dateTimeIst(broker.syncedAt)}.`}
        </p>
      </div>
    );
  }
  if (!broker.syncedAt) return null;
  return (
    <p className="text-xs text-zinc-500 dark:text-zinc-400">
      <span className="mr-1.5 inline-block size-1.5 rounded-full bg-emerald-500 align-middle" />
      Holdings synced from {broker.name} {broker.syncedAt >= Date.parse(`${todayIso()}T00:00:00+05:30`) ? "at" : "on"}{" "}
      {whenIst(broker.syncedAt, todayIso())}
    </p>
  );
}

function EventChip({ event, today }: { event: MarketEvent; today: string }) {
  return (
    <div
      title={`${event.title}${event.confirmed ? "" : " (expected date)"}${event.why ? ` — ${event.why}` : ""}`}
      className="mt-1 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300"
    >
      ◷ {CATEGORIES[event.category]} · {eventDay(event.date, today)}
      {!event.confirmed && " (exp.)"}
    </div>
  );
}

function StockName({ symbol, name }: { symbol: string; name: string | null }) {
  const { ticker, exchange } = splitSymbol(symbol);
  return (
    <div>
      <div className="font-medium">
        {ticker}
        <span className="ml-1.5 text-[10px] font-normal text-zinc-400">{exchange}</span>
      </div>
      {name && <div className="max-w-56 truncate text-xs text-zinc-500 dark:text-zinc-400">{name}</div>}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  toneOf,
  small,
}: {
  label: string;
  value: string;
  sub?: string;
  toneOf?: number | null;
  small?: boolean;
}) {
  const color = toneOf === undefined ? "" : tone(toneOf);
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className={`mt-1 font-semibold tracking-tight tabular-nums ${small ? "text-lg" : "text-2xl"} ${color}`}>
        {value}
      </div>
      {sub && <div className={`mt-0.5 text-xs tabular-nums ${toneOf !== undefined && !small ? color : "text-zinc-500 dark:text-zinc-400"}`}>{sub}</div>}
    </div>
  );
}

function timeIst(ms: number) {
  return new Date(ms).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** A time, with the date too when it isn't today. */
function whenIst(ms: number, today: string) {
  return ms >= Date.parse(`${today}T00:00:00+05:30`) ? timeIst(ms) : dateTimeIst(ms);
}

function dateTimeIst(ms: number) {
  return new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function DashboardSkeleton() {
  return (
    <div className="animate-pulse space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="card h-24" />
        ))}
      </div>
      <div className="card h-64" />
    </div>
  );
}
