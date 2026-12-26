"use client";

import { useState } from "react";

export type Slice = { key: string; label: string; valueRs: number; targetPct: number | null; color: string };

const R = 74;
const STROKE = 22;
const SIZE = (R + STROKE / 2) * 2 + 4;
const CIRC = 2 * Math.PI * R;
/** Surface-coloured gap between touching segments, in px along the ring. */
const GAP = 3;

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** Part-to-whole of the portfolio by bucket: a ring with a legend that carries every number. */
export function AllocationRing({ slices }: { slices: Slice[] }) {
  const [active, setActive] = useState<string | null>(null);
  const total = slices.reduce((s, x) => s + x.valueRs, 0);
  const shown = slices.filter((s) => s.valueRs > 0);
  const focus = shown.find((s) => s.key === active) ?? null;

  const lengths = shown.map((s) => (s.valueRs / total) * CIRC);
  const arcs = shown.map((s, i) => ({
    ...s,
    len: lengths[i],
    offset: lengths.slice(0, i).reduce((sum, l) => sum + l, 0),
  }));

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="Allocation by bucket">
          <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
            <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--color-zinc-800)" strokeWidth={STROKE} />
            {arcs.map((a) => (
              <circle
                key={a.key}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth={active === a.key ? STROKE + 4 : STROKE}
                strokeDasharray={`${Math.max(0, a.len - (arcs.length > 1 ? GAP : 0))} ${CIRC}`}
                strokeDashoffset={-a.offset}
                opacity={active && active !== a.key ? 0.45 : 1}
                className="cursor-pointer transition-[opacity,stroke-width]"
                pointerEvents="stroke"
                onPointerEnter={() => setActive(a.key)}
                onPointerLeave={() => setActive(null)}
              >
                <title>{`${a.label}: ${((a.valueRs / total) * 100).toFixed(1)}% · ${inr.format(a.valueRs)}`}</title>
              </circle>
            ))}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="text-xs text-zinc-400">{focus ? focus.label : "Total"}</div>
          <div className="mt-0.5 text-lg font-semibold text-zinc-50">
            {focus ? `${((focus.valueRs / total) * 100).toFixed(1)}%` : inr.format(total)}
          </div>
          {focus && <div className="text-xs text-zinc-400">{inr.format(focus.valueRs)}</div>}
        </div>
      </div>

      <ul className="w-full min-w-0 space-y-1 text-sm">
        {slices.map((s) => {
          const share = total > 0 ? (s.valueRs / total) * 100 : 0;
          return (
            <li
              key={s.key}
              tabIndex={0}
              onPointerEnter={() => setActive(s.key)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(s.key)}
              onBlur={() => setActive(null)}
              className={`flex items-center gap-3 rounded-xl px-2 py-1.5 outline-none transition-colors ${active === s.key ? "bg-zinc-800" : ""}`}
            >
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 truncate text-zinc-300">{s.label}</span>
              <span className="font-medium text-zinc-50 tabular-nums">{share.toFixed(1)}%</span>
              {s.targetPct !== null && (
                <span className="w-16 text-right text-xs text-zinc-500 tabular-nums" title="Your target on Plan">
                  target {s.targetPct}%
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
