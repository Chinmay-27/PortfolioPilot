"use client";

import { useEffect, useRef, useState } from "react";
import type { TrendPoint } from "@/lib/history";

const HEIGHT = 260;
const PAD = { top: 16, right: 64, bottom: 28, left: 52 };
const PORTFOLIO = "var(--color-chart-1)";
const NIFTY = "var(--color-chart-2)";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
const day = (iso: string, withYear = false) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

/** A round step for the % axis that gives roughly four gridlines. */
function niceStep(span: number) {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

/** Today's holdings over the period against Nifty 50, both as % change on one axis. */
export function TrendChart({ points }: { points: TrendPoint[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const values = points.flatMap((p) => (p.niftyPct === null ? [p.portfolioPct] : [p.portfolioPct, p.niftyPct]));
  const step = niceStep(Math.max(1, Math.max(...values) - Math.min(...values)));
  const lo = Math.floor(Math.min(0, ...values) / step) * step;
  const hi = Math.ceil(Math.max(0, ...values) / step) * step;
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo || 1)) * plotH;
  const path = (pick: (p: TrendPoint) => number | null) =>
    points.flatMap((p, i) => (pick(p) === null ? [] : [`${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(pick(p)!).toFixed(1)}`])).join("");
  const portfolioLine = path((p) => p.portfolioPct);
  const niftyLine = path((p) => p.niftyPct);
  const area = `${portfolioLine}L${x(points.length - 1)},${y(lo)}L${x(0)},${y(lo)}Z`;
  // Four date labels, or three where they would crowd.
  const n = points.length - 1;
  const dateTicks = plotW < 400 ? [0, Math.round(n / 2), n] : [0, Math.round(n / 3), Math.round((n * 2) / 3), n];

  const last = points.at(-1)!;
  const shown = active ?? null;
  const p = shown !== null ? points[shown] : null;

  const pick = (clientX: number) => {
    const box = ref.current!.getBoundingClientRect();
    const i = Math.round(((clientX - box.left - PAD.left) / (plotW || 1)) * (points.length - 1));
    setActive(Math.max(0, Math.min(points.length - 1, i)));
  };

  // Keep the two end labels apart when the lines finish close together.
  let endP = y(last.portfolioPct);
  let endN = last.niftyPct !== null ? y(last.niftyPct) : null;
  if (endN !== null && Math.abs(endP - endN) < 16) {
    const mid = (endP + endN) / 2;
    [endP, endN] = endP <= endN ? [mid - 8, mid + 8] : [mid + 8, mid - 8];
  }

  return (
    <div>
      <div className="mb-3 flex items-center gap-5 text-xs text-zinc-400">
        <span className="flex items-center gap-2">
          <span className="h-0.5 w-4 rounded-full" style={{ background: PORTFOLIO }} /> Your holdings
        </span>
        <span className="flex items-center gap-2">
          <span className="h-0.5 w-4 rounded-full" style={{ background: NIFTY }} /> Nifty 50
        </span>
      </div>
      <div
        ref={ref}
        className="relative touch-none outline-none"
        style={{ height: HEIGHT }}
        tabIndex={0}
        role="img"
        aria-label={`Your holdings ${pct(last.portfolioPct)} and Nifty 50 ${last.niftyPct === null ? "unavailable" : pct(last.niftyPct)} from ${day(points[0].date, true)} to ${day(last.date, true)}`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(points.length - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? points.length - 1) - 1));
          if (e.key === "ArrowRight") setActive((a) => Math.min(points.length - 1, (a ?? 0) + 1));
        }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} className="block">
            <defs>
              <linearGradient id="trend-wash" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={PORTFOLIO} stopOpacity="0.16" />
                <stop offset="1" stopColor={PORTFOLIO} stopOpacity="0" />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} stroke="var(--color-zinc-800)" strokeWidth={1} />
                <text x={PAD.left - 10} y={y(t)} dy="0.32em" textAnchor="end" className="fill-zinc-500 text-[11px] tabular-nums">
                  {t === 0 ? "0%" : `${t > 0 ? "+" : ""}${t.toFixed(Number.isInteger(step) ? 0 : 1)}%`}
                </text>
              </g>
            ))}
            {dateTicks.map((i, k) => (
              <text
                key={k}
                x={x(i)}
                y={HEIGHT - 8}
                textAnchor={k === 0 ? "start" : k === dateTicks.length - 1 ? "end" : "middle"}
                className="fill-zinc-500 text-[11px]"
              >
                {day(points[i].date)}
              </text>
            ))}
            <path d={area} fill="url(#trend-wash)" />
            {niftyLine && <path d={niftyLine} fill="none" stroke={NIFTY} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
            <path d={portfolioLine} fill="none" stroke={PORTFOLIO} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

            {/* End labels: the latest change for each line. */}
            <circle cx={x(points.length - 1)} cy={y(last.portfolioPct)} r={4} fill={PORTFOLIO} stroke="var(--color-zinc-900)" strokeWidth={2} />
            <text x={x(points.length - 1) + 10} y={endP} dy="0.32em" className="fill-zinc-100 text-xs font-medium tabular-nums">
              {pct(last.portfolioPct)}
            </text>
            {last.niftyPct !== null && endN !== null && (
              <>
                <circle cx={x(points.length - 1)} cy={y(last.niftyPct)} r={4} fill={NIFTY} stroke="var(--color-zinc-900)" strokeWidth={2} />
                <text x={x(points.length - 1) + 10} y={endN} dy="0.32em" className="fill-zinc-400 text-xs tabular-nums">
                  {pct(last.niftyPct)}
                </text>
              </>
            )}

            {shown !== null && p && (
              <g>
                <line x1={x(shown)} x2={x(shown)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--color-zinc-600)" strokeWidth={1} />
                {p.niftyPct !== null && (
                  <circle cx={x(shown)} cy={y(p.niftyPct)} r={4} fill={NIFTY} stroke="var(--color-zinc-900)" strokeWidth={2} />
                )}
                <circle cx={x(shown)} cy={y(p.portfolioPct)} r={4} fill={PORTFOLIO} stroke="var(--color-zinc-900)" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}
        {shown !== null && p && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-2xl border border-zinc-700/60 bg-zinc-800/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur"
            style={x(shown) > width / 2 ? { right: width - x(shown) + 12 } : { left: x(shown) + 12 }}
          >
            <div className="mb-1.5 text-zinc-400">{day(p.date, true)}</div>
            <div className="flex items-center gap-2">
              <span className="h-0.5 w-3 rounded-full" style={{ background: PORTFOLIO }} />
              <span className="font-semibold text-zinc-50 tabular-nums">{pct(p.portfolioPct)}</span>
              <span className="text-zinc-400">Your holdings · {inr.format(p.valueRs)}</span>
            </div>
            {p.niftyPct !== null && (
              <div className="mt-1 flex items-center gap-2">
                <span className="h-0.5 w-3 rounded-full" style={{ background: NIFTY }} />
                <span className="font-semibold text-zinc-50 tabular-nums">{pct(p.niftyPct)}</span>
                <span className="text-zinc-400">Nifty 50</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
