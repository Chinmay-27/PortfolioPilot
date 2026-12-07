import { Suspense } from "react";
import { io } from "next/cache";
import { refreshEventsNow } from "@/app/actions";
import { EventForm } from "@/components/event-form";
import { EventList } from "@/components/event-list";
import { LongActionButton } from "@/components/long-action-button";
import { readHoldingRefs, todayIso } from "@/lib/data";
import { readRefreshState, readUpcomingEvents, WINDOW_DAYS } from "@/lib/events";
import { splitSymbol } from "@/lib/format";

export default function EventsPage() {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Upcoming events</h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500 dark:text-zinc-400">
            Scheduled events in the next {WINDOW_DAYS} days that can move your holdings: company results and dividends,
            RBI and Indian data, and US data that drives gold and silver. Found daily by Claude Code with web search;
            check the source before acting on an &quot;expected&quot; date.
          </p>
        </div>
        <LongActionButton
          action={refreshEventsNow}
          label="Refresh events"
          hint="Searching the web for event dates. Usually under 2 minutes."
          variant="ghost"
        />
      </div>
      <Suspense fallback={<div className="card h-64 animate-pulse" />}>
        <Events />
      </Suspense>
    </div>
  );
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

  return (
    <>
      <div>
        <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
          {state?.refreshed_at
            ? `Last updated ${new Date(state.refreshed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`
            : "Not searched yet. Click Refresh events, or generate a brief."}
          {state?.last_error && <span className="text-rose-600 dark:text-rose-400"> · Last refresh failed: {state.last_error}</span>}
        </p>
        <div className="card">
          <EventList events={events} today={today} editable />
        </div>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Add an event yourself</h2>
        <EventForm today={today} targets={targets} />
      </section>
    </>
  );
}
