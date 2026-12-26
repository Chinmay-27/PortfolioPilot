import { HORIZON_DAYS, ROUND_TRIP_COST_PCT, signalLabel, type HoldingSignal, type Signal, type Stats } from "@/lib/signals";
import { splitSymbol } from "@/lib/format";

const STYLE: Record<Signal, string> = {
  BUY_MORE: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900",
  HOLD: "bg-zinc-50 text-zinc-700 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-700",
  SELL: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:ring-rose-900",
};

const ICON: Record<Signal, string> = { BUY_MORE: "▲", HOLD: "■", SELL: "▼" };

function statsLine(label: string, s: Stats | undefined) {
  if (!s) return `${label}: no past instances`;
  const sign = s.avgReturnPct >= 0 ? "+" : "";
  return `${label}: up ${s.positivePct.toFixed(0)}% of the time, avg ${sign}${s.avgReturnPct.toFixed(1)}% (${s.days} periods)`;
}

/** Explanation shown on hover: score breakdown and backtest evidence. */
export function signalTooltip(s: HoldingSignal) {
  if (!s.result) return s.heldBack ?? "";
  const r = s.result;
  return [
    `Rules signal: ${signalLabel(r.signal)} (score ${r.score > 0 ? "+" : ""}${r.score})`,
    ...r.factors.map((f) => `  ${f.points > 0 ? "+" : ""}${f.points}  ${f.label}`),
    "",
    ...(r.basedOn ? [`Measured on ${splitSymbol(r.basedOn).ticker}, which stands in for this holding's unreliable price history.`] : []),
    `Next ${HORIZON_DAYS} trading days, separate periods over the last ${r.backtest.years} years`,
    `(leaving out the current streak${r.backtest.streakFrom ? `, since ${r.backtest.streakFrom}` : ""}):`,
    `  ${statsLine(`After "${signalLabel(r.signal)}"`, r.backtest.bySignal[r.signal])}`,
    `  ${statsLine("Any day", r.backtest.base)}`,
    "",
    `Buy or Sell shows only when that history clearly backs it; a Sell must also beat the ${ROUND_TRIP_COST_PCT}% cost of selling and buying back.`,
    ...(s.heldBack ? ["", `Shown as Hold: ${s.heldBack}.`] : []),
  ].join("\n");
}

export function SignalBadge({ signal, compact = false }: { signal: HoldingSignal; compact?: boolean }) {
  return (
    <div title={signalTooltip(signal)} className="cursor-help">
      <span
        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap ${STYLE[signal.signal]}`}
      >
        {ICON[signal.signal]} {signalLabel(signal.signal)}
      </span>
      {!compact && signal.heldBack && signal.result && signal.result.signal !== "HOLD" && (
        <div className="mt-0.5 text-[11px] whitespace-nowrap text-zinc-500 dark:text-zinc-400">
          rules: {signalLabel(signal.result.signal)} ✕
        </div>
      )}
    </div>
  );
}
