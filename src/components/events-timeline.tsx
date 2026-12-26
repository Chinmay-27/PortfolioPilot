"use client";

import { useState } from "react";

type Importance = "high" | "medium" | "low";

export type TimelineDay = {
  date: string;
  /** Long label for the tooltip, e.g. "Tomorrow · Thu, 31 Dec". */
  label: string;
  /** Short axis label, e.g. "31 Dec" or "Today". */
  axis: string;
  counts: Record<Importance, number>;
  titles: { title: string; importance: Importance }[];
};

const SERIES: { key: Importance; label: string; color: string }[] = [
  { key: "high", label: "High", color: "var(--color-chart-3)" },
  { key: "medium", label: "Medium", color: "var(--color-chart-4)" },
  { key: "low", label: "Low", color: "var(--color-chart-5)" },
];
const LABEL: Record<Importance, string> = { high: "High", medium: "Medium", low: "Low" };

const HEIGHT = 180;
const TOOLTIP_TITLES = 4;

const total = (d: TimelineDay) => d.counts.high + d.counts.medium + d.counts.low;

/** Events per day over the window, stacked by importance (high at the baseline). */
export function EventsTimeline({ days }: { days: TimelineDay[] }) {
  const [active, setActive] = useState<string | null>(null);
  const top = Math.max(0, ...days.map(total));
  // An even axis maximum so the middle gridline lands on a whole number of events.
  const max = Math.max(2, top + (top % 2));
  const ticks = [0, max / 2, max];
  const totals = SERIES.map((s) => days.reduce((n, d) => n + d.counts[s.key], 0));
  const n = days.length;
  const axisAt = days.map((_, i) => i).filter((i) => i % 7 === 0);

  return (
    <div>
      <ul className="mb-6 flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="Legend">
        {SERIES.map((s, i) => (
          <li key={s.key} className="flex items-center gap-2 text-zinc-400">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
            {s.label}
            <span className="font-medium text-zinc-50 tabular-nums">{totals[i]}</span>
          </li>
        ))}
      </ul>

      <div className="flex gap-3">
        <div className="relative w-4 shrink-0 text-right text-[11px] text-zinc-500 tabular-nums" style={{ height: HEIGHT }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: HEIGHT - (t / max) * HEIGHT }}>
              {t}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height: HEIGHT }}>
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 h-px bg-zinc-800" style={{ top: HEIGHT - (t / max) * HEIGHT }} />
            ))}
            <div className="absolute inset-0 flex items-end gap-0.5">
              {days.map((d, i) => {
                const sum = total(d);
                const align = i < n / 3 ? "left-0" : i >= (2 * n) / 3 ? "right-0" : "left-1/2 -translate-x-1/2";
                return (
                  <button
                    key={d.date}
                    type="button"
                    tabIndex={sum === 0 ? -1 : 0}
                    aria-label={`${d.label}: ${sum} ${sum === 1 ? "event" : "events"}${sum ? ` (${SERIES.filter((s) => d.counts[s.key]).map((s) => `${d.counts[s.key]} ${s.label.toLowerCase()}`).join(", ")})` : ""}`}
                    onPointerEnter={() => setActive(d.date)}
                    onPointerLeave={() => setActive(null)}
                    onFocus={() => setActive(d.date)}
                    onBlur={() => setActive(null)}
                    className="relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center rounded-md outline-none focus-visible:bg-zinc-800/60"
                  >
                    {sum > 0 && (
                      <span
                        className="flex w-full max-w-6 flex-col-reverse gap-px overflow-hidden rounded-t-[4px] transition-opacity"
                        style={{ opacity: active && active !== d.date ? 0.45 : 1 }}
                      >
                        {SERIES.filter((s) => d.counts[s.key] > 0).map((s) => (
                          <span
                            key={s.key}
                            className="block w-full"
                            style={{ height: (d.counts[s.key] / max) * HEIGHT - 1, background: s.color }}
                          />
                        ))}
                      </span>
                    )}
                    {active === d.date && (
                      <span
                        className={`pointer-events-none absolute bottom-full z-10 mb-2 rounded-xl border border-zinc-700/60 bg-zinc-800 px-3 py-2 text-left text-xs whitespace-nowrap shadow-xl ${align}`}
                      >
                        <span className="block font-semibold text-zinc-50 tabular-nums">
                          {sum} {sum === 1 ? "event" : "events"}
                        </span>
                        <span className="block text-zinc-400">{d.label}</span>
                        {d.titles.slice(0, TOOLTIP_TITLES).map((t, j) => (
                          <span key={j} className="mt-1 block max-w-60 truncate text-zinc-300">
                            <span className="text-zinc-500">{LABEL[t.importance]} · </span>
                            {t.title}
                          </span>
                        ))}
                        {d.titles.length > TOOLTIP_TITLES && (
                          <span className="mt-1 block text-zinc-500">+{d.titles.length - TOOLTIP_TITLES} more</span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="relative mt-2 h-4 text-[11px] text-zinc-400">
            {axisAt.map((i) => (
              <span
                key={i}
                className={`absolute whitespace-nowrap ${i === 0 ? "" : "-translate-x-1/2"}`}
                style={{ left: i === 0 ? 0 : `${((i + 0.5) / n) * 100}%` }}
              >
                {days[i].axis}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
