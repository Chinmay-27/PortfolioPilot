"use server";

import { refresh } from "next/cache";
import { readHoldingRefs, readOpenSymbols } from "@/lib/data";
import {
  BROAD_TARGETS, CATEGORIES, deleteEventById, insertManualEvent, readRefreshState, refreshEvents,
  type Category, type Importance,
} from "@/lib/events";
import { BUCKETS, writeTargets, type BucketKey } from "@/lib/allocation";
import { createBrief, retryVerdict } from "@/lib/brief";
import { syncGroww } from "@/lib/groww";
import { getQuotes } from "@/lib/quotes";

export type FormState = {
  ok: boolean;
  message: string;
  /** Echoed back on error so the form keeps what the user typed. */
  values?: Record<string, string>;
} | null;

function field(formData: FormData, name: string) {
  return String(formData.get(name) ?? "").trim();
}

function formValues(formData: FormData) {
  return Object.fromEntries([...formData.entries()].map(([k, v]) => [k, String(v)]));
}

export async function refreshPrices() {
  await syncGroww({ force: true });
  await getQuotes(readOpenSymbols(), { force: true });
  refresh();
}

export async function generateBrief(): Promise<FormState> {
  try {
    const { verdictError } = await createBrief();
    refresh();
    return verdictError
      ? { ok: false, message: `Saved the market numbers, but the AI verdict failed: ${verdictError}` }
      : { ok: true, message: "Brief ready." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function retryBriefVerdict(): Promise<FormState> {
  try {
    const { verdictError } = await retryVerdict();
    refresh();
    return verdictError ? { ok: false, message: `The AI verdict failed again: ${verdictError}` } : { ok: true, message: "Verdict ready." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function refreshEventsNow(): Promise<FormState> {
  await refreshEvents(readHoldingRefs(), { force: true });
  refresh();
  const error = readRefreshState()?.last_error;
  return error ? { ok: false, message: error } : { ok: true, message: "Events updated." };
}

export async function addEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  const fail = (message: string): FormState => ({ ok: false, message, values });

  const date = field(formData, "date");
  const time = field(formData, "time");
  const title = field(formData, "title");
  const category = field(formData, "category");
  const importance = field(formData, "importance");
  const source = field(formData, "source");
  const allowed = new Set<string>([...BROAD_TARGETS, ...readOpenSymbols()]);
  const affects = formData.getAll("affects").map(String).filter((a) => allowed.has(a));

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("Enter a valid date.");
  if (time && !/^\d{2}:\d{2}$/.test(time)) return fail("Enter the time as HH:MM.");
  if (!title) return fail("Give the event a title.");
  if (!(category in CATEGORIES)) return fail("Choose a category.");
  if (!["high", "medium", "low"].includes(importance)) return fail("Choose an importance.");
  if (affects.length === 0) return fail("Choose at least one thing it affects.");
  if (source && !/^https?:\/\//.test(source)) return fail("Source must be a web link (https://…).");

  insertManualEvent({
    date,
    timeIst: time || null,
    title,
    category: category as Category,
    affects,
    importance: importance as Importance,
    why: field(formData, "why") || null,
    sourceUrl: source || null,
  });
  refresh();
  return { ok: true, message: `Added "${title}".` };
}

export async function deleteEvent(id: number): Promise<FormState> {
  deleteEventById(id);
  refresh();
  return { ok: true, message: "Event deleted." };
}

export async function saveTargets(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  const targets = {} as Record<BucketKey, number>;
  for (const b of BUCKETS) {
    const pct = Number(field(formData, b.key) || 0);
    if (!(pct >= 0 && pct <= 100)) return { ok: false, message: `${b.label} must be between 0 and 100.`, values };
    targets[b.key] = pct;
  }
  const total = BUCKETS.reduce((s, b) => s + targets[b.key], 0);
  if (Math.abs(total - 100) > 0.01) {
    return { ok: false, message: `Targets add up to ${total}%. Make them add up to 100%.`, values };
  }
  writeTargets(targets);
  refresh();
  return { ok: true, message: "Targets saved." };
}
