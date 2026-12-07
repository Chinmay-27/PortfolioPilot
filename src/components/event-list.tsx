import { deleteEvent } from "@/app/actions";
import { CATEGORIES, type MarketEvent } from "@/lib/events";
import { splitSymbol } from "@/lib/format";
import { DeleteButton } from "./delete-button";

const IMPORTANCE = {
  high: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:ring-rose-900",
  medium: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900",
  low: "bg-zinc-50 text-zinc-600 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-700",
} as const;

const TARGET_LABEL: Record<string, string> = { MARKET: "Market", GOLD: "Gold", SILVER: "Silver" };

export function targetLabel(target: string) {
  return TARGET_LABEL[target] ?? splitSymbol(target).ticker;
}

export function eventDay(iso: string, today: string) {
  if (iso === today) return "Today";
  const d = new Date(`${iso}T00:00:00Z`);
  const t = new Date(`${today}T00:00:00Z`);
  const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  const label = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return diff === 1 ? `Tomorrow · ${label}` : label;
}

function time12(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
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
    return <p className="px-4 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">No upcoming events found.</p>;
  }
  return (
    <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
      {events.map((e) => (
        <li key={e.id} className={`flex gap-4 px-4 ${compact ? "py-2.5" : "py-3"}`}>
          <div className="w-28 shrink-0 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            <div className="font-medium text-zinc-700 dark:text-zinc-300">{eventDay(e.date, today)}</div>
            {e.timeIst && <div>{time12(e.timeIst)} IST</div>}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{e.title}</span>
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ring-1 ring-inset ${IMPORTANCE[e.importance]}`}>
                {e.importance}
              </span>
              {!e.confirmed && (
                <span className="text-[11px] text-zinc-400" title="Date not officially announced yet">
                  expected
                </span>
              )}
            </div>
            <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {CATEGORIES[e.category]} · {e.affects.map(targetLabel).join(", ")}
              {e.sourceUrl && (
                <>
                  {" · "}
                  <a href={e.sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-zinc-800 dark:hover:text-zinc-200">
                    source
                  </a>
                </>
              )}
              {e.origin === "manual" && " · added by you"}
            </div>
            {!compact && e.why && <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">{e.why}</p>}
          </div>
          {editable && (
            <DeleteButton action={deleteEvent.bind(null, e.id)} confirmText={`Delete "${e.title}"?`} />
          )}
        </li>
      ))}
    </ul>
  );
}
