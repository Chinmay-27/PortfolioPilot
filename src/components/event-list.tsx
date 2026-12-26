import { deleteEvent } from "@/app/actions";
import { CATEGORIES, type Importance, type MarketEvent } from "@/lib/events";
import { splitSymbol } from "@/lib/format";
import { DeleteButton } from "./delete-button";
import { Chip } from "./ui";

export const IMPORTANCE_LABEL: Record<Importance, string> = { high: "High", medium: "Medium", low: "Low" };
export const IMPORTANCE_CHIP = { high: "coral", medium: "amber", low: "neutral" } as const;
/** Ring colour of the compact list's dot, matching the importance chips. */
const IMPORTANCE_DOT: Record<Importance, string> = {
  high: "border-rose-400",
  medium: "border-amber-400",
  low: "border-zinc-500",
};
const IMPORTANCE_TEXT: Record<Importance, string> = {
  high: "text-rose-300",
  medium: "text-amber-300",
  low: "text-zinc-400",
};

const TARGET_LABEL: Record<string, string> = { MARKET: "Market", GOLD: "Gold", SILVER: "Silver" };

export function targetLabel(target: string) {
  return TARGET_LABEL[target] ?? splitSymbol(target).ticker;
}

/** Whole days from `today` to `iso` (both YYYY-MM-DD). */
export function daysFrom(today: string, iso: string) {
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function eventDay(iso: string, today: string) {
  if (iso === today) return "Today";
  const d = new Date(`${iso}T00:00:00Z`);
  const label = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return daysFrom(today, iso) === 1 ? `Tomorrow · ${label}` : label;
}

export function time12(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export function SourceLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className="underline hover:text-zinc-200">
      source
    </a>
  );
}

export function EventList({
  events,
  today,
  editable = false,
  compact = false,
}: {
  events: MarketEvent[];
  today: string;
  editable?: boolean;
  compact?: boolean;
}) {
  if (events.length === 0) {
    return <p className="px-6 py-6 text-center text-sm text-zinc-500">No upcoming events found.</p>;
  }
  return compact ? (
    <CompactList events={events} today={today} editable={editable} />
  ) : (
    <DayList events={events} today={today} editable={editable} />
  );
}

/** A short list for side panels: a coloured ring for importance, the title, and a muted meta line. */
function CompactList({ events, today, editable }: { events: MarketEvent[]; today: string; editable: boolean }) {
  return (
    <ul className="py-1">
      {events.map((e) => (
        <li key={e.id} className="flex gap-3.5 px-6 py-2.5">
          <span
            aria-hidden
            title={`${IMPORTANCE_LABEL[e.importance]} importance`}
            className={`mt-1 size-3 shrink-0 rounded-full border-2 ${IMPORTANCE_DOT[e.importance]}`}
          />
          <div className="min-w-0 flex-1">
            <div className="text-sm leading-snug font-medium text-zinc-50">{e.title}</div>
            <div className="mt-1 text-xs text-zinc-400 tabular-nums">
              {eventDay(e.date, today)}
              {e.timeIst && ` · ${time12(e.timeIst)} IST`}
              {!e.confirmed && (
                <span className="text-zinc-500" title="Date not officially announced yet">
                  {" "}· expected
                </span>
              )}
            </div>
            <div className="mt-0.5 text-xs text-zinc-500">
              <span className={IMPORTANCE_TEXT[e.importance]}>{IMPORTANCE_LABEL[e.importance]}</span>
              {" · "}
              {CATEGORIES[e.category]} · {e.affects.map(targetLabel).join(", ")}
              {e.sourceUrl && (
                <span className="whitespace-nowrap">
                  {" · "}
                  <SourceLink url={e.sourceUrl} />
                </span>
              )}
              {e.origin === "manual" && " · added by you"}
            </div>
          </div>
          {editable && <DeleteButton action={deleteEvent.bind(null, e.id)} confirmText={`Delete "${e.title}"?`} />}
        </li>
      ))}
    </ul>
  );
}

const BUCKETS = [
  { label: "Next 7 days", until: 7 },
  { label: "The week after", until: 14 },
  { label: "Further out", until: Infinity },
];

/** The full list: grouped into weeks, then days, with a calendar-style date block per day. */
function DayList({ events, today, editable }: { events: MarketEvent[]; today: string; editable: boolean }) {
  const days: { date: string; events: MarketEvent[] }[] = [];
  for (const e of events) {
    const last = days.at(-1);
    if (last?.date === e.date) last.events.push(e);
    else days.push({ date: e.date, events: [e] });
  }
  const buckets = BUCKETS.map((b, i) => {
    const lower = i === 0 ? -Infinity : BUCKETS[i - 1].until;
    const inBucket = days.filter((d) => {
      const diff = daysFrom(today, d.date);
      return diff >= lower && diff < b.until;
    });
    return { ...b, days: inBucket, count: inBucket.reduce((n, d) => n + d.events.length, 0) };
  }).filter((b) => b.days.length > 0);

  return (
    <div>
      {buckets.map((b) => (
        <section key={b.label} aria-label={b.label}>
          <div className="flex items-center justify-between gap-3 border-y border-zinc-800 bg-zinc-950/40 px-6 py-2 text-xs">
            <span className="font-medium text-zinc-300">{b.label}</span>
            <span className="text-zinc-500">
              {b.count} {b.count === 1 ? "event" : "events"}
            </span>
          </div>
          <ul className="divide-y divide-zinc-800/70">
            {b.days.map((d) => (
              <li key={d.date} className="flex gap-4 px-6 py-5 sm:gap-6">
                <DateBlock iso={d.date} today={today} />
                <ul className="min-w-0 flex-1 space-y-5">
                  {d.events.map((e) => (
                    <EventRow key={e.id} event={e} editable={editable} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function DateBlock({ iso, today }: { iso: string; today: string }) {
  const d = new Date(`${iso}T00:00:00Z`);
  const diff = daysFrom(today, iso);
  const top = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
  const isToday = diff === 0;
  return (
    <div
      className={`flex w-16 shrink-0 flex-col items-center self-start rounded-2xl py-2 tabular-nums ${
        isToday ? "bg-lilac text-ink" : "bg-zinc-950/60 text-zinc-50"
      }`}
    >
      <span className={`text-[11px] font-medium ${isToday ? "" : "text-zinc-400"}`}>{top}</span>
      <span className="text-2xl leading-tight font-medium">{d.getUTCDate()}</span>
      <span className={`text-[11px] ${isToday ? "" : "text-zinc-500"}`}>
        {d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}
      </span>
    </div>
  );
}

function EventRow({ event: e, editable }: { event: MarketEvent; editable: boolean }) {
  return (
    <li className="flex flex-col gap-1 sm:flex-row sm:gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="text-sm font-medium text-zinc-50">{e.title}</span>
          <Chip tone={IMPORTANCE_CHIP[e.importance]}>{IMPORTANCE_LABEL[e.importance]}</Chip>
          {!e.confirmed && (
            <Chip tone="outline" title="Date not officially announced yet">
              expected
            </Chip>
          )}
        </div>
        <div className="mt-1 text-xs text-zinc-500">
          {e.timeIst && <span className="text-zinc-400 tabular-nums">{time12(e.timeIst)} IST · </span>}
          {CATEGORIES[e.category]}
          {e.sourceUrl && (
            <>
              {" · "}
              <SourceLink url={e.sourceUrl} />
            </>
          )}
          {e.origin === "manual" && " · added by you"}
        </div>
        {e.why && <p className="mt-2 text-sm text-zinc-300">{e.why}</p>}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-zinc-500">Affects</span>
          {e.affects.map((t) => (
            <Chip key={t}>{targetLabel(t)}</Chip>
          ))}
        </div>
      </div>
      {editable && (
        <div className="-ml-2 shrink-0 self-start sm:ml-0">
          <DeleteButton action={deleteEvent.bind(null, e.id)} confirmText={`Delete "${e.title}"?`} />
        </div>
      )}
    </li>
  );
}
