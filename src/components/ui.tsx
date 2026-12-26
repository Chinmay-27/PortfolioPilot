import type { ReactNode } from "react";

/**
 * Layout pieces shared by every page, matching the Dashboard: a page header, titled panels,
 * stat tiles and small chips. Colours come from the theme in globals.css.
 */

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Small line above the title, e.g. a back link. */
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 text-sm text-zinc-500">{eyebrow}</div>}
        <h1 className="text-3xl font-medium tracking-tight text-zinc-50">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A titled section on the dark panel surface. `flush` drops the body padding, for tables. */
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
  flush = false,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  const header = (title || action) && (
    <div className={`flex flex-wrap items-start justify-between gap-3 ${flush ? "px-6 pt-6 pb-4" : "mb-5"}`}>
      <div className="min-w-0">
        {title && <h2 className="panel-title">{title}</h2>}
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
  return (
    <section className={`card min-w-0 ${flush ? "overflow-hidden" : "p-6"} ${className}`}>
      {header}
      {children}
    </section>
  );
}

/** One headline number with its label, like the Dashboard's tiles. */
export function StatTile({
  label,
  value,
  sub,
  valueClassName = "text-zinc-50",
  size = "md",
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  valueClassName?: string;
  size?: "sm" | "md" | "lg";
}) {
  const text = size === "lg" ? "text-4xl" : size === "sm" ? "text-xl" : "text-3xl";
  return (
    <div className="card min-w-0 p-5">
      <div className="text-sm text-zinc-400">{label}</div>
      <div className={`mt-2 font-medium tracking-tight ${text} ${valueClassName}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

const CHIP_TONES = {
  neutral: "bg-zinc-800 text-zinc-300",
  lilac: "bg-lilac text-ink",
  lime: "bg-lime text-ink",
  coral: "bg-rose-400 text-ink",
  amber: "bg-amber-400/15 text-amber-300",
  outline: "border border-zinc-700 text-zinc-300",
} as const;

/** A small rounded label: status, category, importance. */
export function Chip({ children, tone = "neutral", title }: { children: ReactNode; tone?: keyof typeof CHIP_TONES; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${CHIP_TONES[tone]}`}>
      {children}
    </span>
  );
}

/** A notice strip: amber for warnings, lime for good news, neutral for information. */
export function Notice({ children, tone = "amber" }: { children: ReactNode; tone?: "amber" | "lime" | "neutral" }) {
  const style =
    tone === "amber"
      ? "border-amber-500/30 bg-amber-400/10 text-amber-100"
      : tone === "lime"
        ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-100"
        : "border-zinc-700 bg-zinc-900 text-zinc-300";
  return <div className={`rounded-2xl border px-5 py-3.5 text-sm ${style}`}>{children}</div>;
}
