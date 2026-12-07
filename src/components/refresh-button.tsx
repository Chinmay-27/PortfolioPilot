"use client";

import { useTransition } from "react";
import { refreshPrices } from "@/app/actions";

export function RefreshButton() {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="btn-ghost"
      disabled={pending}
      onClick={() => startTransition(() => refreshPrices())}
    >
      <span className={pending ? "animate-spin" : ""}>↻</span>
      {pending ? "Refreshing…" : "Refresh"}
    </button>
  );
}
