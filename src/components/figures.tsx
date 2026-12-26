import { money, signedMoney } from "@/lib/format";

/** A rupee amount with the paise dimmed, as in "₹1,64,321.45". */
export function Amount({ value, signed = false }: { value: number | null | undefined; signed?: boolean }) {
  const text = signed ? signedMoney(value) : money(value);
  const dot = text.lastIndexOf(".");
  if (dot < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, dot)}
      <span className="text-zinc-500">{text.slice(dot)}</span>
    </>
  );
}

/** A change as a small pill: lime when up, coral when down. `value` is a fraction (0.0123 = 1.23%). */
export function DeltaChip({ value, title }: { value: number | null | undefined; title?: string }) {
  if (value == null || !Number.isFinite(value)) return null;
  const pct = value * 100;
  const flat = Math.abs(pct) < 0.005;
  const style = flat ? "bg-zinc-800 text-zinc-300" : pct > 0 ? "bg-lime text-ink" : "bg-rose-400 text-ink";
  return (
    <span title={title} className={`inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${style}`}>
      {pct > 0 ? "+" : ""}
      {pct.toFixed(2)}%{!flat && <span aria-hidden>{pct > 0 ? "↗" : "↘"}</span>}
    </span>
  );
}
