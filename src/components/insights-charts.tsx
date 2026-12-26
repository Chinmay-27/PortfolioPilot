import type { ReactNode } from "react";

/**
 * Small server-rendered charts for the Insights page. Tooltips are CSS-only: each mark's row is a
 * focusable `group`, so hover and keyboard focus both reveal it, and every value is also a direct label.
 */

const SAME = "var(--color-chart-1)";
const OPPOSITE = "var(--color-chart-3)";

export type DivergingRow = {
  key: string;
  label: string;
  value: number;
  /** Direct label at the end of the row. */
  valueText: string;
  /** Tooltip: the value first, then what it means. */
  tipValue: string;
  tipLabel: string;
};

/** Signed values as horizontal bars meeting at a zero line: positive right, negative left. */
export function DivergingBars({ rows, max, tick }: { rows: DivergingRow[]; max: number; tick: (n: number) => string }) {
  const grid = "grid grid-cols-[6.5rem_minmax(0,1fr)_3.25rem] items-center gap-3 sm:grid-cols-[9.5rem_minmax(0,1fr)_3.25rem]";
  return (
    <div>
      <ul className="space-y-0.5">
        {rows.map((r) => {
          const width = Math.min(1, Math.abs(r.value) / max) * 50;
          const up = r.value >= 0;
          return (
            <li
              key={r.key}
              tabIndex={0}
              aria-label={`${r.label}: ${r.tipValue}. ${r.tipLabel}`}
              className={`group relative rounded-lg px-1 py-1.5 outline-none hover:bg-zinc-800/40 focus-visible:bg-zinc-800/60 ${grid}`}
            >
              <span className="truncate text-xs text-zinc-300" title={r.label}>
                {r.label}
              </span>
              <span className="relative h-3">
                <span className="absolute -inset-y-1 left-1/2 w-px bg-zinc-600" />
                <span
                  className={`absolute inset-y-0 ${up ? "left-1/2 rounded-r-[4px]" : "right-1/2 rounded-l-[4px]"}`}
                  style={{ width: `${width}%`, background: up ? SAME : OPPOSITE }}
                />
              </span>
              <span className="text-right text-xs text-zinc-50 tabular-nums">{r.valueText}</span>
              <Tip value={r.tipValue} label={r.tipLabel} />
            </li>
          );
        })}
      </ul>
      <div className={`mt-1 px-1 text-[11px] text-zinc-500 tabular-nums ${grid}`} aria-hidden>
        <span />
        <span className="flex justify-between">
          <span>{tick(-max)}</span>
          <span>0</span>
          <span>{tick(max)}</span>
        </span>
        <span />
      </div>
    </div>
  );
}

/** Legend for DivergingBars. */
export function DirectionLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
      <Swatch color={SAME}>Same direction</Swatch>
      <Swatch color={OPPOSITE}>Opposite way</Swatch>
    </div>
  );
}

/** Explained vs unexplained share as one bar: the explained part filled, the rest the empty track. */
export function ExplainedMeter({ explained, height = "h-3" }: { explained: number; height?: string }) {
  return (
    <span className={`relative block w-full rounded-[4px] bg-zinc-800 ${height}`}>
      <span
        className={`absolute inset-y-0 left-0 rounded-r-[4px] ${height}`}
        style={{ width: `${Math.max(0, Math.min(100, explained))}%`, background: SAME }}
      />
    </span>
  );
}

export function ExplainedLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
      <Swatch color={SAME}>Explained by drivers</Swatch>
      <Swatch color="var(--color-zinc-800)">Company-specific news or noise</Swatch>
    </div>
  );
}

/** One row per holding: how much of its daily moves the drivers explain. Rows link to the holding's card. */
export function ExplainedChart({ rows }: { rows: { ticker: string; explained: number }[] }) {
  const grid = "grid grid-cols-[6.5rem_minmax(0,1fr)_2.75rem] items-center gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_3rem]";
  return (
    <div>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={r.ticker}>
            <a
              href={`#${r.ticker}`}
              aria-label={`${r.ticker}: ${r.explained}% explained by its drivers, ${100 - r.explained}% company-specific news or noise`}
              className={`group relative rounded-lg px-1 py-1.5 outline-none hover:bg-zinc-800/40 focus-visible:bg-zinc-800/60 ${grid}`}
            >
              <span className="truncate text-sm text-zinc-300">{r.ticker}</span>
              <ExplainedMeter explained={r.explained} />
              <span className="text-right text-sm text-zinc-50 tabular-nums">{r.explained}%</span>
              <Tip value={`${r.explained}% explained`} label={`${r.ticker} · ${100 - r.explained}% company-specific or noise`} />
            </a>
          </li>
        ))}
      </ul>
      <div className={`mt-1 px-1 text-[11px] text-zinc-500 tabular-nums ${grid}`} aria-hidden>
        <span />
        <span className="flex justify-between">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </span>
        <span />
      </div>
    </div>
  );
}

function Swatch({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
      {children}
    </span>
  );
}

function Tip({ value, label }: { value: string; label: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-max max-w-72 -translate-x-1/2 rounded-xl border border-zinc-700/60 bg-zinc-800 px-3 py-2 text-left text-xs shadow-xl group-hover:block group-focus-visible:block"
    >
      <span className="block font-semibold text-zinc-50 tabular-nums">{value}</span>
      <span className="text-zinc-400">{label}</span>
    </span>
  );
}
