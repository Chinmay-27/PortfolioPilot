"use client";

import { useActionState, useState } from "react";
import { saveTargets } from "@/app/actions";
import { FormMessage, SubmitButton } from "./form-bits";

type Bucket = { key: string; label: string; targetPct: number };

export function TargetsForm({ buckets }: { buckets: Bucket[] }) {
  const [state, formAction] = useActionState(saveTargets, null);
  const v = state?.ok ? undefined : state?.values;
  const [total, setTotal] = useState(() => buckets.reduce((s, b) => s + b.targetPct, 0));

  return (
    <form
      action={formAction}
      onChange={(e) => {
        const data = new FormData(e.currentTarget);
        setTotal(buckets.reduce((s, b) => s + Number(data.get(b.key) || 0), 0));
      }}
      className="card grid gap-4 p-5"
    >
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {buckets.map((b) => (
          <div key={b.key}>
            <label htmlFor={`target-${b.key}`} className="label">{b.label} (%)</label>
            <input
              id={`target-${b.key}`}
              name={b.key}
              type="number"
              min="0"
              max="100"
              step="1"
              required
              defaultValue={v?.[b.key] ?? b.targetPct}
              className="input"
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton>Save targets</SubmitButton>
        <span className={`text-sm tabular-nums ${total === 100 ? "text-zinc-500 dark:text-zinc-400" : "text-rose-600 dark:text-rose-400"}`}>
          Total {total}%
        </span>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
