"use client";

import { useActionState, useState } from "react";
import { saveTargets } from "@/app/actions";
import { FormMessage, SubmitButton } from "./form-bits";

type Bucket = { key: string; label: string; targetPct: number; color: string };

export function TargetsForm({ buckets }: { buckets: Bucket[] }) {
  const [state, formAction] = useActionState(saveTargets, null);
  const v = state?.ok ? undefined : state?.values;
  const [values, setValues] = useState(() => buckets.map((b) => b.targetPct));
  const total = values.reduce((s, x) => s + x, 0);
  const scale = Math.max(100, total);

  return (
    <form
      action={formAction}
      onChange={(e) => {
        const data = new FormData(e.currentTarget);
        setValues(buckets.map((b) => Number(data.get(b.key) || 0)));
      }}
      className="grid gap-5"
    >
      <div className="grid gap-2.5">
        {buckets.map((b) => (
          <div key={b.key} className="flex items-center gap-3">
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: b.color }} />
            <label htmlFor={`target-${b.key}`} className="min-w-0 flex-1 truncate text-sm text-zinc-300">
              {b.label}
            </label>
            <div className="relative w-24 shrink-0">
              <input
                id={`target-${b.key}`}
                name={b.key}
                type="number"
                min="0"
                max="100"
                step="1"
                required
                defaultValue={v?.[b.key] ?? b.targetPct}
                className="input pr-8 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm text-zinc-500">%</span>
            </div>
          </div>
        ))}
      </div>

      {/* What the entered targets add up to, in the bucket colours. */}
      <div>
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-zinc-800" aria-hidden>
          {buckets.map((b, i) =>
            values[i] > 0 ? (
              <div key={b.key} style={{ width: `${(values[i] / scale) * 100}%`, background: b.color }} />
            ) : null,
          )}
        </div>
        <div className="mt-2 flex items-center justify-between text-sm tabular-nums">
          <span className={total === 100 ? "text-zinc-400" : "text-rose-600 dark:text-rose-400"}>Total {total}%</span>
          <span className="text-xs text-zinc-500">must add up to 100%</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton>Save targets</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
