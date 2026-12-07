"use client";

import { useTransition } from "react";
import type { FormState } from "@/app/actions";

export function DeleteButton({
  action,
  confirmText,
}: {
  action: () => Promise<FormState>;
  confirmText: string;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(confirmText)) return;
        startTransition(async () => {
          const result = await action();
          if (result && !result.ok) window.alert(result.message);
        });
      }}
      className="rounded-md px-2 py-1 text-xs font-medium text-zinc-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-950 dark:hover:text-rose-400"
    >
      {pending ? "Deleting…" : "Delete"}
    </button>
  );
}
