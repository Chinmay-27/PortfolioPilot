"use client";

import { useActionState } from "react";
import { addEvent } from "@/app/actions";
import { FormMessage, SubmitButton } from "./form-bits";

const CATEGORY_OPTIONS = [
  ["results", "Results"],
  ["dividend", "Dividend"],
  ["corporate", "Corporate action"],
  ["central_bank", "Central bank"],
  ["economic_data", "Economic data"],
  ["policy", "Policy"],
  ["market", "Market"],
  ["other", "Other"],
] as const;

export function EventForm({ today, targets }: { today: string; targets: { value: string; label: string }[] }) {
  const [state, formAction] = useActionState(addEvent, null);
  const v = state?.ok ? undefined : state?.values;

  return (
    <form action={formAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
      <div className="col-span-full">
        <label htmlFor="title" className="label">Event</label>
        <input id="title" name="title" required placeholder="e.g. Tata Steel Q3 results" defaultValue={v?.title} className="input" />
      </div>
      <div>
        <label htmlFor="date" className="label">Date</label>
        <input id="date" name="date" type="date" required min={today} defaultValue={v?.date ?? today} className="input" />
      </div>
      <div>
        <label htmlFor="time" className="label">Time (IST, optional)</label>
        <input id="time" name="time" type="time" defaultValue={v?.time} className="input" />
      </div>
      <div>
        <label htmlFor="category" className="label">Category</label>
        <select id="category" name="category" defaultValue={v?.category ?? "results"} className="input">
          {CATEGORY_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="importance" className="label">Importance</label>
        <select id="importance" name="importance" defaultValue={v?.importance ?? "medium"} className="input">
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>
      <div className="col-span-full">
        <label htmlFor="source" className="label">Source link (optional)</label>
        <input id="source" name="source" type="url" placeholder="https://…" defaultValue={v?.source} className="input" />
      </div>
      <fieldset className="col-span-full">
        <legend className="label">Affects</legend>
        <div className="flex flex-wrap gap-2">
          {targets.map((t) => (
            <label
              key={t.value}
              className="cursor-pointer rounded-full border border-zinc-700 px-3 py-1 text-sm text-zinc-300 transition-colors hover:border-zinc-500 has-checked:border-lilac has-checked:bg-lilac has-checked:text-ink has-focus-visible:ring-2 has-focus-visible:ring-lilac/40"
            >
              <input type="checkbox" name="affects" value={t.value} className="sr-only" />
              {t.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="col-span-full">
        <label htmlFor="why" className="label">Notes (optional)</label>
        <input id="why" name="why" placeholder="Why it matters" defaultValue={v?.why} className="input" />
      </div>
      <div className="col-span-full flex flex-wrap items-center gap-4 pt-1">
        <SubmitButton>Add event</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
