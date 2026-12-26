"use client";

import { useState, type ReactNode } from "react";

/** Small charts for the Morning brief: the opening-move strip and the per-holding move bars. */

const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
const RANGE = "var(--color-chart-1)";
const ESTIMATE = "var(--color-chart-1)";
const ACTUAL = "var(--color-chart-2)";
const UP = "var(--color-emerald-400)";
const DOWN = "var(--color-rose-400)";
const RING = "var(--color-zinc-900)";

/** A round step that gives roughly four gridlines over `span`. */
function niceStep(span: number) {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

function Tooltip({ x, children }: { x: number; children: ReactNode }) {
  // Anchor to the side away from the nearer edge so the tooltip never leaves the panel.
  const style = x < 30 ? { left: `${x}%` } : x > 70 ? { right: `${100 - x}%` } : { left: `${x}%`, transform: "translateX(-50%)" };
  return (
    <div
      className="pointer-events-none absolute bottom-full z-10 mb-2 rounded-xl border border-zinc-700/60 bg-zinc-800 px-3 py-2 text-xs whitespace-nowrap shadow-xl"
      style={style}
    >
      {children}
    </div>
  );
}

type StripMark = { key: string; x: number; value: ReactNode; label: string };

/**
 * Nifty's opening move on one % axis: the verdict's expected range, the gap estimate and, once
 * graded, the actual open. Values are also listed in the legend underneath.
 */
export function OpenRangeStrip({
  range,
  estimate,
  estimateLabel,
  actual,
}: {
  range: { low: number; high: number } | null;
  estimate: number | null;
  estimateLabel: string;
  actual: number | null;
}) {
  const [active, setActive] = useState<string | null>(null);
  const values = [0, ...(range ? [range.low, range.high] : []), ...(estimate !== null ? [estimate] : []), ...(actual !== null ? [actual] : [])];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = niceStep(Math.max(0.2, max - min));
  const lo = Math.floor((min - step * 0.3) / step) * step;
  const hi = Math.ceil((max + step * 0.3) / step) * step;
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const x = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  const digits = Number.isInteger(step) ? 0 : Number.isInteger(Math.round(step * 1e6) / 1e5) ? 1 : 2;

  const marks: StripMark[] = [
    ...(range ? [{ key: "range", x: x((range.low + range.high) / 2), value: `${pct(range.low)} to ${pct(range.high)}`, label: "Expected open range" }] : []),
    ...(estimate !== null ? [{ key: "estimate", x: x(estimate), value: pct(estimate), label: estimateLabel }] : []),
    ...(actual !== null ? [{ key: "actual", x: x(actual), value: pct(actual), label: "Actual open" }] : []),
  ];
  const shown = marks.find((m) => m.key === active);
  const hover = (key: string) => ({
    onPointerEnter: () => setActive(key),
    onPointerLeave: () => setActive(null),
    onFocus: () => setActive(key),
    onBlur: () => setActive(null),
  });

  return (
    <div>
      <div className="relative h-16">
        {ticks.map((t) => (
          <div
            key={t}
            className={`absolute inset-y-0 w-px ${Math.abs(t) < 1e-9 ? "bg-zinc-500" : "bg-zinc-800"}`}
            style={{ left: `${x(t)}%` }}
          />
        ))}
        {range && (
          <button
            type="button"
            aria-label={`Expected open range: ${pct(range.low)} to ${pct(range.high)}`}
            className="absolute inset-y-1 cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-lilac/60"
            style={{
              left: `${x(range.low)}%`,
              width: `${x(range.high) - x(range.low)}%`,
              background: `color-mix(in srgb, ${RANGE} 16%, transparent)`,
              borderLeft: `2px solid ${RANGE}`,
              borderRight: `2px solid ${RANGE}`,
            }}
            {...hover("range")}
          />
        )}
        {estimate !== null && (
          <Dot label={`${estimateLabel}: ${pct(estimate)}`} x={x(estimate)} top="35%" color={ESTIMATE} {...hover("estimate")} />
        )}
        {actual !== null && <Dot label={`Actual open: ${pct(actual)}`} x={x(actual)} top="65%" color={ACTUAL} {...hover("actual")} />}
        {shown && (
          <Tooltip x={shown.x}>
            <span className="block font-semibold text-zinc-50 tabular-nums">{shown.value}</span>
            <span className="text-zinc-400">{shown.label}</span>
          </Tooltip>
        )}
      </div>
      <div className="relative mt-1.5 h-4 text-[11px] text-zinc-500 tabular-nums">
        {ticks.map((t, i) => (
          <span
            key={t}
            className="absolute"
            style={
              i === 0 ? { left: 0 } : i === ticks.length - 1 ? { right: 0 } : { left: `${x(t)}%`, transform: "translateX(-50%)" }
            }
          >
            {Math.abs(t) < 1e-9 ? "0%" : `${t > 0 ? "+" : ""}${t.toFixed(digits)}%`}
          </span>
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-400">
        {range && (
          <li className="flex items-center gap-2">
            <span
              className="h-3 w-4 rounded-sm"
              style={{ background: `color-mix(in srgb, ${RANGE} 16%, transparent)`, borderLeft: `2px solid ${RANGE}`, borderRight: `2px solid ${RANGE}` }}
            />
            Expected range <span className="font-medium text-zinc-100 tabular-nums">{pct(range.low)} to {pct(range.high)}</span>
          </li>
        )}
        {estimate !== null && (
          <li className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ background: ESTIMATE }} />
            {estimateLabel} <span className="font-medium text-zinc-100 tabular-nums">{pct(estimate)}</span>
          </li>
        )}
        {actual !== null && (
          <li className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ background: ACTUAL }} />
            Actual open <span className="font-medium text-zinc-100 tabular-nums">{pct(actual)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

function Dot({
  label,
  x,
  top,
  color,
  ...handlers
}: {
  label: string;
  x: number;
  top: string;
  color: string;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 cursor-default items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-lilac/60"
      style={{ left: `${x}%`, top }}
      {...handlers}
    >
      <span className="size-3 rounded-full" style={{ background: color, boxShadow: `0 0 0 2px ${RING}` }} />
    </button>
  );
}

/** Legend for the per-holding move bars. */
export function MoveLegend({ graded }: { graded: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
      <span className="flex items-center gap-2">
        <span className="flex h-2.5 w-4 overflow-hidden rounded-[3px]">
          <span className="w-1/2" style={{ background: DOWN }} />
          <span className="w-1/2" style={{ background: UP }} />
        </span>
        Expected move, down / up
      </span>
      {graded && (
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-zinc-50" />
          Actual, on the same basis
        </span>
      )}
    </span>
  );
}

/**
 * One holding's expected move as a bar from a zero line (coral down, lime up), with the graded
 * actual as a dot. `scale` is the largest absolute move across holdings, so rows compare.
 */
export function MoveBar({
  ticker,
  est,
  basis,
  actual,
  hit,
  scale,
}: {
  ticker: string;
  est: number | null;
  basis: string | null;
  actual: number | null;
  hit: boolean | null;
  scale: number;
}) {
  const [open, setOpen] = useState(false);
  if (est === null && actual === null) return null;
  const pos = (v: number) => 50 + (Math.max(-scale, Math.min(scale, v)) / scale) * 50;
  const width = est !== null ? Math.abs(pos(est) - 50) : 0;
  return (
    <button
      type="button"
      aria-label={`${ticker}: expected ${est === null ? "unknown" : pct(est)}${actual !== null ? `, actual ${pct(actual)}` : ""}`}
      className="relative block h-7 w-28 cursor-default rounded outline-none focus-visible:ring-2 focus-visible:ring-lilac/60"
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <span className="absolute inset-y-0 left-1/2 w-px bg-zinc-600" />
      {est !== null && width > 0 && (
        <span
          className={`absolute top-1/2 h-2.5 -translate-y-1/2 ${est > 0 ? "rounded-r-[4px]" : "rounded-l-[4px]"}`}
          style={{
            ...(est > 0 ? { left: "50%" } : { right: "50%" }),
            width: `${Math.max(width, 1)}%`,
            background: est > 0 ? UP : DOWN,
          }}
        />
      )}
      {actual !== null && (
        <span
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-50"
          style={{ left: `${pos(actual)}%`, boxShadow: `0 0 0 2px ${RING}` }}
        />
      )}
      {open && (
        <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded-xl border border-zinc-700/60 bg-zinc-800 px-3 py-2 text-left text-xs whitespace-nowrap shadow-xl">
          <span className="block">
            <span className="font-semibold text-zinc-50 tabular-nums">{est === null ? "—" : pct(est)}</span>{" "}
            <span className="text-zinc-400">expected{basis ? ` ${basis}` : ""}</span>
          </span>
          {actual !== null && (
            <span className="block">
              <span className="font-semibold text-zinc-50 tabular-nums">{pct(actual)}</span>{" "}
              <span className="text-zinc-400">
                actual{hit !== null ? (hit ? " · outlook right" : " · outlook wrong") : ""}
              </span>
            </span>
          )}
        </span>
      )}
    </button>
  );
}
