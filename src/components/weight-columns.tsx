"use client";

import { useState } from "react";

export type Column = { key: string; label: string; valueRs: number; weightPct: number };

const HEIGHT = 200;
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** Each holding's share of the portfolio, largest first. One series, so one colour. */
export function WeightColumns({ columns }: { columns: Column[] }) {
  const [active, setActive] = useState<string | null>(null);
  const top = Math.max(...columns.map((c) => c.weightPct), 1);
  // Round the axis up to a clean 10%.
  const max = Math.ceil(top / 10) * 10;
  const ticks = [0, max / 2, max];

  return (
    <div className="flex gap-3">
      <div className="relative w-9 shrink-0 text-right text-[11px] text-zinc-500 tabular-nums" style={{ height: HEIGHT }}>
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: HEIGHT - (t / max) * HEIGHT }}>
            {t}%
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative" style={{ height: HEIGHT }}>
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 h-px bg-zinc-800" style={{ top: HEIGHT - (t / max) * HEIGHT }} />
          ))}
          <div className="absolute inset-0 flex items-end justify-around gap-2">
            {columns.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-label={`${c.label}: ${c.weightPct.toFixed(1)}%, ${inr.format(c.valueRs)}`}
                onPointerEnter={() => setActive(c.key)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(c.key)}
                onBlur={() => setActive(null)}
                className="group relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center outline-none"
              >
                {/* The hit area is the whole column slot; the bar is at most 24px wide. */}
                <span
                  className="relative w-full max-w-6 rounded-t-[4px] transition-opacity"
                  style={{
                    height: `${(c.weightPct / max) * 100}%`,
                    background: "var(--color-chart-1)",
                    opacity: active && active !== c.key ? 0.45 : 1,
                  }}
                >
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[11px] whitespace-nowrap text-zinc-300 tabular-nums">
                    {c.weightPct.toFixed(0)}%
                  </span>
                </span>
                {active === c.key && (
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 rounded-xl border border-zinc-700/60 bg-zinc-800 px-3 py-2 text-left text-xs whitespace-nowrap shadow-xl">
                    <span className="block font-semibold text-zinc-50 tabular-nums">{inr.format(c.valueRs)}</span>
                    <span className="text-zinc-400">
                      {c.label} · {c.weightPct.toFixed(1)}%
                    </span>
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 flex justify-around gap-2">
          {columns.map((c) => (
            <span key={c.key} className="min-w-0 flex-1 truncate text-center text-[11px] text-zinc-400">
              {c.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
