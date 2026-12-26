import { completeTodaysBrief } from "@/lib/brief";

/**
 * For the morning job (scripts/morning-brief.sh): makes today's brief, replaces one made overnight
 * before the morning's cues were out, or retries a failed verdict, whichever is needed. Safe to call
 * on every run. Requires the BRIEF_TRIGGER_TOKEN from .env.
 */
export async function POST(request: Request) {
  const token = process.env.BRIEF_TRIGGER_TOKEN;
  if (!token || request.headers.get("x-brief-token") !== token) {
    return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
  }
  try {
    return Response.json({ ok: true, ...(await completeTodaysBrief()) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
