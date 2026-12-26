"use client";

import { useEffect, useRef, useState } from "react";

/** Charts for the brief's track record: estimate vs actual per day, and each estimate's typical miss. */

export type TrackDay = {
  date: string;
  /** Nifty's opening move: the brief's gap estimate and the actual open. */
  open: { est: number | null; actual: number | null };
  /** The portfolio estimate and the graded actual it is compared with. */
  portfolio: { est: number | null; actual: number | null };
};

type Mode = "open" | "portfolio";

const MODES: Record<Mode, { label: string; actual: string }> = {
  open: { label: "Nifty open", actual: "Actual open" },
  portfolio: { label: "Your portfolio", actual: "Graded actual" },
};

const HEIGHT = 300;
const PAD = { top: 16, right: 16, bottom: 28, left: 52 };
const EST = "var(--color-chart-1)";
const ACTUAL = "var(--color-chart-2)";
const RING = "var(--color-zinc-900)";

const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
const day = (iso: string, withYear = false) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

function niceStep(span: number) {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

/** Each graded day's estimate against what happened, as two lines on one % axis. */
export function TrackChart({ days }: { days: TrackDay[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const hasPortfolio = days.some((d) => d.portfolio.est !== null && d.portfolio.actual !== null);
  const [mode, setMode] = useState<Mode>("open");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const points = days.map((d) => ({ date: d.date, ...d[mode] }));
  const values = points.flatMap((p) => [p.est, p.actual].filter((v): v is number => v !== null));
  const step = niceStep(Math.max(0.2, Math.max(0, ...values) - Math.min(0, ...values)));
  const lo = Math.floor(Math.min(0, ...values) / step) * step;
  const hi = Math.ceil(Math.max(0, ...values) / step) * step;
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const digits = Number.isInteger(step) ? 0 : Number.isInteger(Math.round(step * 1e6) / 1e5) ? 1 : 2;

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo || 1)) * plotH;
  // Missing values break the line rather than bridging the gap.
  const path = (pick: (p: (typeof points)[number]) => number | null) => {
    let d = "";
    let pen = false;
    points.forEach((p, i) => {
      const v = pick(p);
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const estLine = path((p) => p.est);
  const actualLine = path((p) => p.actual);
  const markers = points.length <= 40;
  const n = points.length - 1;
  const dateTicks = n === 0 ? [0] : plotW < 400 ? [0, Math.round(n / 2), n] : [0, Math.round(n / 3), Math.round((n * 2) / 3), n];
  const p = active !== null ? points[active] : null;

  const pick = (clientX: number) => {
    const box = ref.current!.getBoundingClientRect();
    const i = Math.round(((clientX - box.left - PAD.left) / (plotW || 1)) * n);
    setActive(Math.max(0, Math.min(n, i)));
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-5 text-xs text-zinc-400">
          <span className="flex items-center gap-2">
            <span className="h-0.5 w-4 rounded-full" style={{ background: EST }} /> Estimate
          </span>
          <span className="flex items-center gap-2">
            <span className="h-0.5 w-4 rounded-full" style={{ background: ACTUAL }} /> {MODES[mode].actual}
          </span>
        </div>
        {hasPortfolio && (
          <div className="segmented" role="group" aria-label="What to compare">
            {(Object.keys(MODES) as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={m === mode}
                onClick={() => setMode(m)}
                className={`segment ${m === mode ? "segment-active" : ""}`}
              >
                {MODES[m].label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        ref={ref}
        className="relative touch-none rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-lilac/60"
        style={{ height: HEIGHT }}
        tabIndex={0}
        role="img"
        aria-label={`${MODES[mode].label}: estimate against ${MODES[mode].actual.toLowerCase()} for ${points.length} graded days. Use the arrow keys to step through days.`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(n)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? n) - 1));
          if (e.key === "ArrowRight") setActive((a) => Math.min(n, (a ?? 0) + 1));
        }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} className="block">
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + plotW}
                  y1={y(t)}
                  y2={y(t)}
                  stroke={Math.abs(t) < 1e-9 ? "var(--color-zinc-600)" : "var(--color-zinc-800)"}
                  strokeWidth={1}
                />
                <text x={PAD.left - 10} y={y(t)} dy="0.32em" textAnchor="end" className="fill-zinc-500 text-[11px] tabular-nums">
                  {Math.abs(t) < 1e-9 ? "0%" : `${t > 0 ? "+" : ""}${t.toFixed(digits)}%`}
                </text>
              </g>
            ))}
            {dateTicks.map((i, k) => (
              <text
                key={k}
                x={x(i)}
                y={HEIGHT - 8}
                textAnchor={dateTicks.length === 1 ? "middle" : k === 0 ? "start" : k === dateTicks.length - 1 ? "end" : "middle"}
                className="fill-zinc-500 text-[11px]"
              >
                {day(points[i].date)}
              </text>
            ))}
            {active !== null && (
              <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--color-zinc-600)" strokeWidth={1} />
            )}
            <path d={actualLine} fill="none" stroke={ACTUAL} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <path d={estLine} fill="none" stroke={EST} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {points.map((pt, i) => (
              <g key={pt.date}>
                {pt.actual !== null && (markers || i === active) && (
                  <circle cx={x(i)} cy={y(pt.actual)} r={4} fill={ACTUAL} stroke={RING} strokeWidth={2} />
                )}
                {pt.est !== null && (markers || i === active) && (
                  <circle cx={x(i)} cy={y(pt.est)} r={4} fill={EST} stroke={RING} strokeWidth={2} />
                )}
              </g>
            ))}
          </svg>
        )}
        {p && active !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-2xl border border-zinc-700/60 bg-zinc-800/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur"
            style={x(active) > width / 2 ? { right: width - x(active) + 12 } : { left: x(active) + 12 }}
          >
            <div className="mb-1.5 text-zinc-400">{day(p.date, true)}</div>
            <div className="flex items-center gap-2">
              <span className="h-0.5 w-3 rounded-full" style={{ background: EST }} />
              <span className="font-semibold text-zinc-50 tabular-nums">{p.est === null ? "—" : pct(p.est)}</span>
              <span className="text-zinc-400">Estimate</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="h-0.5 w-3 rounded-full" style={{ background: ACTUAL }} />
              <span className="font-semibold text-zinc-50 tabular-nums">{p.actual === null ? "—" : pct(p.actual)}</span>
              <span className="text-zinc-400">{MODES[mode].actual}</span>
            </div>
            {p.est !== null && p.actual !== null && (
              <div className="mt-1.5 border-t border-zinc-700/60 pt-1.5 text-zinc-400">
                Missed by <span className="font-medium text-zinc-100 tabular-nums">{Math.abs(p.est - p.actual).toFixed(2)} pts</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** One estimate's typical miss as a bar against the largest miss. Single series, so one colour. */
export function MissBar({ label, value, max }: { label: string; value: number; max: number }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      aria-label={`${label}: typical miss ${value.toFixed(2)} points`}
      className="relative flex h-6 w-40 cursor-default items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-lilac/60"
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <span className="absolute inset-y-0 left-0 w-px bg-zinc-600" />
      <span
        className="h-2.5 rounded-r-[4px]"
        style={{ width: `${max > 0 ? Math.max(1, (value / max) * 100) : 0}%`, background: "var(--color-chart-1)" }}
      />
      {open && (
        <span className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 rounded-xl border border-zinc-700/60 bg-zinc-800 px-3 py-2 text-left text-xs whitespace-nowrap shadow-xl">
          <span className="font-semibold text-zinc-50 tabular-nums">{value.toFixed(2)} pts</span>{" "}
          <span className="text-zinc-400">{label}</span>
        </span>
      )}
    </button>
  );
}
