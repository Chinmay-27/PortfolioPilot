import { retryVerdict } from "@/lib/brief";

/**
 * Retries the AI verdict for today's brief from its saved data, for the morning job
 * (scripts/morning-brief.sh) when the first attempt failed. Requires the BRIEF_TRIGGER_TOKEN from .env.
 */
export async function POST(request: Request) {
  const token = process.env.BRIEF_TRIGGER_TOKEN;
  if (!token || request.headers.get("x-brief-token") !== token) {
    return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
  }
  try {
    return Response.json({ ok: true, ...(await retryVerdict()) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
