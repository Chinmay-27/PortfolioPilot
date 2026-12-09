"use client";

import { useActionState } from "react";
import { importTransactions } from "@/app/actions";
import { FormMessage, SubmitButton } from "./form-bits";

export function ImportForm() {
  const [state, formAction] = useActionState(importTransactions, null);
  return (
    <form action={formAction} className="card grid gap-3 p-5">
      <div>
        <h2 className="text-sm font-semibold">Import trade history</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          On Groww, go to Reports and download your stocks order history or P&amp;L report, then save it as CSV. Any
          CSV with date, buy/sell, stock, quantity and price columns works. Trades already recorded are skipped.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label htmlFor="import-file" className="sr-only">CSV file</label>
        <input id="import-file" name="file" type="file" accept=".csv,text/csv" required className="text-sm" />
        <SubmitButton>Import</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
