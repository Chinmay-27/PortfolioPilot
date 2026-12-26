"use client";

import { useState } from "react";

export type MixBucket = { key: string; label: string; color: string; value: number; pct: number; targetPct: number };

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/**
 * The whole portfolio as two 100% bars, now and target, in the bucket colours. Hovering or
 * focusing a bucket (on a bar or in the legend) shows its numbers; the table below lists them all.
 */
export function PlanMixBars({ buckets }: { buckets: MixBucket[] }) {
  const [active, setActive] = useState<string | null>(null);
  const focus = buckets.find((b) => b.key === active) ?? null;
  const targetTotal = buckets.reduce((s, b) => s + b.targetPct, 0);

  const bar = (label: string, share: (b: MixBucket) => number, total: number) => {
    const shown = buckets.filter((b) => share(b) > 0);
    return (
      <div className="flex items-center gap-4">
        <span className="w-12 shrink-0 text-xs text-zinc-500">{label}</span>
        <div className="flex h-6 min-w-0 flex-1 gap-[2px]" role="img" aria-label={`${label}: ${shown.map((b) => `${b.label} ${share(b).toFixed(1)}%`).join(", ")}`}>
          {shown.length === 0 && <div className="h-full flex-1 rounded-[4px] bg-zinc-800" />}
          {shown.map((b) => (
            <div
              key={b.key}
              onPointerEnter={() => setActive(b.key)}
              onPointerLeave={() => setActive(null)}
              className="h-full min-w-[3px] transition-opacity first:rounded-l-[4px] last:rounded-r-[4px]"
              style={{
                flexGrow: total > 0 ? share(b) / total : 0,
                flexBasis: 0,
                background: b.color,
                opacity: active && active !== b.key ? 0.35 : 1,
              }}
            />
          ))}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="mb-4 h-11" aria-live="polite">
        {focus ? (
          <>
            <div className="text-lg font-semibold text-zinc-50 tabular-nums">
              {focus.pct.toFixed(1)}% <span className="text-sm font-normal text-zinc-400">now · target {focus.targetPct}%</span>
            </div>
            <div className="text-xs text-zinc-400">
              {focus.label} · {inr.format(focus.value)}
            </div>
          </>
        ) : (
          <>
            <div className="text-sm text-zinc-300">Now vs target, by bucket</div>
            <div className="text-xs text-zinc-500">Hover or tab through the buckets for their numbers</div>
          </>
        )}
      </div>
      <div className="space-y-3">
        {bar("Now", (b) => b.pct, 100)}
        {bar("Target", (b) => b.targetPct, targetTotal)}
      </div>
      <ul className="mt-5 flex flex-wrap gap-x-1 gap-y-1 text-sm">
        {buckets.map((b) => (
          <li key={b.key}>
            <button
              type="button"
              aria-label={`${b.label}: ${b.pct.toFixed(1)}% now, target ${b.targetPct}%, ${inr.format(b.value)}`}
              onPointerEnter={() => setActive(b.key)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(b.key)}
              onBlur={() => setActive(null)}
              className={`flex cursor-default items-center gap-2 rounded-full px-2.5 py-1 text-zinc-300 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-lilac/40 ${active === b.key ? "bg-zinc-800" : ""}`}
            >
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: b.color }} />
              {b.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
