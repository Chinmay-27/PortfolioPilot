"use client";

import { useEffect, useState, useTransition } from "react";
import type { FormState } from "@/app/actions";

/** Button for slow Server Actions (Claude calls): shows elapsed time and any error. */
export function LongActionButton({
  action,
  label,
  hint,
  variant = "primary",
}: {
  action: () => Promise<FormState>;
  label: string;
  hint: string;
  variant?: "primary" | "ghost";
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<FormState>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [pending]);

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={variant === "primary" ? "btn" : "btn-ghost"}
        disabled={pending}
        onClick={() => {
          setResult(null);
          setElapsed(0);
          startTransition(async () => setResult(await action()));
        }}
      >
        {pending ? `Working… ${elapsed}s` : label}
      </button>
      {pending && <span className="text-xs text-zinc-500 dark:text-zinc-400">{hint}</span>}
      {result && !result.ok && (
        <span role="alert" className="max-w-md text-right text-xs text-rose-600 dark:text-rose-400">
          {result.message}
        </span>
      )}
    </div>
  );
}
