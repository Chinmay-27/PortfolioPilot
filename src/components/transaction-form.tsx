"use client";

import { useActionState, useState } from "react";
import { addTransaction } from "@/app/actions";
import { money } from "@/lib/format";
import { FormMessage, SubmitButton } from "./form-bits";

export function TransactionForm({ today, symbols }: { today: string; symbols: string[] }) {
  const [state, formAction] = useActionState(addTransaction, null);
  const [total, setTotal] = useState<number | null>(null);
  const v = state?.ok ? undefined : state?.values;

  return (
    <form
      action={formAction}
      onChange={(e) => {
        const data = new FormData(e.currentTarget);
        const q = Number(data.get("quantity"));
        const p = Number(data.get("price"));
        const f = Number(data.get("fees") || 0);
        const sign = data.get("type") === "SELL" ? -1 : 1;
        setTotal(q > 0 && p >= 0 ? q * p + sign * f : null);
      }}
      onReset={() => setTotal(null)}
      className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4"
    >
      <fieldset className="sm:col-span-2 lg:col-span-4">
        <legend className="label">Type</legend>
        <div className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-700">
          {(["BUY", "SELL"] as const).map((t) => (
            <label
              key={t}
              className="cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium text-zinc-500 has-checked:bg-zinc-900 has-checked:text-white dark:has-checked:bg-zinc-100 dark:has-checked:text-zinc-900"
            >
              <input
                type="radio"
                name="type"
                value={t}
                defaultChecked={(v?.type ?? "BUY") === t}
                className="sr-only"
              />
              {t === "BUY" ? "Buy" : "Sell"}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="lg:col-span-2">
        <label htmlFor="symbol" className="label">Symbol</label>
        <input
          id="symbol"
          name="symbol"
          required
          list="known-symbols"
          placeholder="e.g. RELIANCE, INFY, HDFCBANK"
          autoComplete="off"
          defaultValue={v?.symbol}
          className="input uppercase placeholder:normal-case"
        />
        <datalist id="known-symbols">
          {symbols.map((s) => <option key={s} value={s} />)}
        </datalist>
      </div>
      <div>
        <label htmlFor="exchange" className="label">Exchange</label>
        <select id="exchange" name="exchange" defaultValue={v?.exchange ?? "NSE"} className="input">
          <option value="NSE">NSE</option>
          <option value="BSE">BSE</option>
        </select>
      </div>
      <div>
        <label htmlFor="date" className="label">Trade date</label>
        <input id="date" name="date" type="date" required max={today} defaultValue={v?.date ?? today} className="input" />
      </div>

      <div>
        <label htmlFor="quantity" className="label">Quantity</label>
        <input id="quantity" name="quantity" type="number" required min="1" step="1" defaultValue={v?.quantity} className="input" />
      </div>
      <div>
        <label htmlFor="price" className="label">Price per share (₹)</label>
        <input id="price" name="price" type="number" required min="0" step="0.01" defaultValue={v?.price} className="input" />
      </div>
      <div>
        <label htmlFor="fees" className="label">Brokerage + taxes (₹)</label>
        <input id="fees" name="fees" type="number" min="0" step="0.01" placeholder="0" defaultValue={v?.fees} className="input" />
      </div>
      <div>
        <label htmlFor="notes" className="label">Notes</label>
        <input id="notes" name="notes" placeholder="Optional" defaultValue={v?.notes} className="input" />
      </div>

      <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
        <SubmitButton>Add transaction</SubmitButton>
        {total !== null && (
          <span className="text-sm text-zinc-500 tabular-nums dark:text-zinc-400">Net amount: {money(total)}</span>
        )}
        <FormMessage state={state} />
      </div>
    </form>
  );
}
