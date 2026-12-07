"use client";

import { useActionState } from "react";
import { addDividend } from "@/app/actions";
import { splitSymbol } from "@/lib/format";
import { FormMessage, SubmitButton } from "./form-bits";

export function DividendForm({ today, symbols }: { today: string; symbols: string[] }) {
  const [state, formAction] = useActionState(addDividend, null);
  const v = state?.ok ? undefined : state?.values;

  return (
    <form action={formAction} className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label htmlFor="symbol" className="label">Stock</label>
        <select id="symbol" name="symbol" required defaultValue={v?.symbol ?? ""} className="input">
          <option value="" disabled>
            {symbols.length ? "Choose a stock" : "Add a transaction first"}
          </option>
          {symbols.map((s) => {
            const { ticker, exchange } = splitSymbol(s);
            return (
              <option key={s} value={s}>
                {ticker} ({exchange})
              </option>
            );
          })}
        </select>
      </div>
      <div>
        <label htmlFor="date" className="label">Payment date</label>
        <input id="date" name="date" type="date" required max={today} defaultValue={v?.date ?? today} className="input" />
      </div>
      <div>
        <label htmlFor="amount" className="label">Amount received (₹)</label>
        <input id="amount" name="amount" type="number" required min="0.01" step="0.01" placeholder="Net of TDS" defaultValue={v?.amount} className="input" />
      </div>
      <div>
        <label htmlFor="notes" className="label">Notes</label>
        <input id="notes" name="notes" placeholder="e.g. Final dividend FY26" defaultValue={v?.notes} className="input" />
      </div>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
        <SubmitButton>Add dividend</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
