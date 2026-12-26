import { Suspense } from "react";
import { io } from "next/cache";
import { refreshEventsNow } from "@/app/actions";
import { EventForm } from "@/components/event-form";
import { daysFrom, EventList, eventDay, IMPORTANCE_CHIP, IMPORTANCE_LABEL, SourceLink, targetLabel, time12 } from "@/components/event-list";
import { EventsTimeline, type TimelineDay } from "@/components/events-timeline";
import { LongActionButton } from "@/components/long-action-button";
import { Chip, Notice, PageHeader, Panel, StatTile } from "@/components/ui";
import { readHoldingRefs, todayIso } from "@/lib/data";
import {
  addDays,
  CATEGORIES,
  eventAffectsHolding,
  readRefreshState,
  readUpcomingEvents,
  WINDOW_DAYS,
  type MarketEvent,
} from "@/lib/events";
import { splitSymbol } from "@/lib/format";

export default function EventsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Upcoming events"
        subtitle={
          <>
            Scheduled events in the next {WINDOW_DAYS} days that can move your holdings: company results and dividends,
            RBI and Indian data, and US data that drives gold and silver.
          </>
        }
        actions={
          <LongActionButton
            action={refreshEventsNow}
            label="Refresh events"
            hint="Searching the web for event dates. Usually under 2 minutes."
            variant="ghost"
          />
        }
      />
      <Suspense
        fallback={
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="card h-72 animate-pulse lg:col-span-2" />
              <div className="card h-72 animate-pulse" />
            </div>
            <div className="card h-96 animate-pulse" />
          </div>
        }
      >
        <Events />
      </Suspense>
    </div>
  );
}

function shortDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

async function Events() {
  await io();
  const today = todayIso();
  const events = readUpcomingEvents();
  const state = readRefreshState();
  const holdings = readHoldingRefs();
  const targets = [
    { value: "MARKET", label: "Market" },
    { value: "GOLD", label: "Gold" },
    { value: "SILVER", label: "Silver" },
    ...holdings.map((h) => ({ value: h.symbol, label: splitSymbol(h.symbol).ticker })),
  ];

  const thisWeek = events.filter((e) => daysFrom(today, e.date) < 7);
  const high = events.filter((e) => e.importance === "high");
  const onHoldings = events.filter((e) => holdings.some((h) => eventAffectsHolding(e, h)));
  const confirmed = events.filter((e) => e.confirmed).length;
  const nextBig = high[0];

  // One column per day of the window, today included (the same range readUpcomingEvents reads).
  const days: TimelineDay[] = Array.from({ length: WINDOW_DAYS + 1 }, (_, i) => {
    const date = addDays(today, i);
    const onDay = events.filter((e) => e.date === date);
    return {
      date,
      label: eventDay(date, today),
      axis: i === 0 ? "Today" : shortDate(date),
      counts: {
        high: onDay.filter((e) => e.importance === "high").length,
        medium: onDay.filter((e) => e.importance === "medium").length,
        low: onDay.filter((e) => e.importance === "low").length,
      },
      titles: onDay.map((e) => ({ title: e.title, importance: e.importance })),
    };
  });

  const updated = state?.refreshed_at
    ? `Last updated ${new Date(state.refreshed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`
    : "Not searched yet. Click Refresh events, or generate a brief.";

  return (
    <>
      <p className="-mt-2 text-xs text-zinc-500">
        <span
          className={`mr-1.5 inline-block size-1.5 rounded-full align-middle ${
            state?.last_error ? "bg-rose-400" : state?.refreshed_at ? "bg-emerald-500" : "bg-zinc-500"
          }`}
        />
        {updated}
      </p>
      {state?.last_error && <Notice>Last refresh failed: {state.last_error}</Notice>}

      <section className="grid gap-6 lg:grid-cols-3">
        <Panel title={`Next ${WINDOW_DAYS} days`} subtitle="Events per day, by importance" className="lg:col-span-2">
          <EventsTimeline days={days} />
        </Panel>
        <NextBigEvent event={nextBig} today={today} />
      </section>

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
        <StatTile
          label="Next 7 days"
          value={thisWeek.length}
          sub={`${thisWeek.filter((e) => e.importance === "high").length} high importance`}
        />
        <StatTile label="High importance" value={high.length} sub={`In the next ${WINDOW_DAYS} days`} />
        <StatTile label="On your holdings" value={onHoldings.length} sub="Not counting market-wide events" />
        <StatTile
          label="Confirmed dates"
          value={
            <>
              {confirmed}
              <span className="text-xl text-zinc-500"> of {events.length}</span>
            </>
          }
          sub="The rest are expected"
        />
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <Panel flush title="All upcoming events" subtitle={`Next ${WINDOW_DAYS} days, by day`} className="lg:col-span-2">
          <EventList events={events} today={today} editable />
          <p className="border-t border-zinc-800 px-6 py-4 text-xs text-zinc-500">
            Found daily by Claude Code with web search; check the source before acting on an &quot;expected&quot; date.
          </p>
        </Panel>
        <Panel title="Add an event yourself" subtitle="For anything the daily search missed" className="lg:sticky lg:top-6 lg:self-start">
          <EventForm today={today} targets={targets} />
        </Panel>
      </section>
    </>
  );
}

/** The next high-importance event, with a countdown: the page's one big figure. */
function NextBigEvent({ event: e, today }: { event: MarketEvent | undefined; today: string }) {
  if (!e) {
    return (
      <Panel title="Next big event" subtitle="The next high-importance event">
        <p className="text-sm text-zinc-500">No high-importance events in the next {WINDOW_DAYS} days.</p>
      </Panel>
    );
  }
  const diff = daysFrom(today, e.date);
  return (
    <Panel title="Next big event" subtitle="The next high-importance event">
      <div className="text-5xl font-medium tracking-tight text-zinc-50 tabular-nums">
        {diff <= 0 ? (
          "Today"
        ) : diff === 1 ? (
          "Tomorrow"
        ) : (
          <>
            {diff}
            <span className="text-2xl text-zinc-500"> days</span>
          </>
        )}
      </div>
      <p className="mt-2 text-sm text-zinc-400 tabular-nums">
        {eventDay(e.date, today)}
        {e.timeIst && ` · ${time12(e.timeIst)} IST`}
      </p>
      <div className="mt-5 border-t border-zinc-800 pt-5">
        <div className="text-base font-medium text-zinc-50">{e.title}</div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Chip tone={IMPORTANCE_CHIP[e.importance]}>{IMPORTANCE_LABEL[e.importance]}</Chip>
          <Chip>{CATEGORIES[e.category]}</Chip>
          {!e.confirmed && (
            <Chip tone="outline" title="Date not officially announced yet">
              expected
            </Chip>
          )}
        </div>
        {e.why && <p className="mt-3 text-sm text-zinc-300">{e.why}</p>}
        <p className="mt-3 text-xs text-zinc-500">
          Affects {e.affects.map(targetLabel).join(", ")}
          {e.sourceUrl && (
            <>
              {" · "}
              <SourceLink url={e.sourceUrl} />
            </>
          )}
        </p>
      </div>
    </Panel>
  );
}
