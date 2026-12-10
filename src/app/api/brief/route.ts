import { createBrief } from "@/lib/brief";

/**
 * Generates today's brief for scheduled jobs (scripts/morning-brief.sh).
 * Requires the BRIEF_TRIGGER_TOKEN from .env; disabled when it isn't set.
 */
export async function POST(request: Request) {
  const token = process.env.BRIEF_TRIGGER_TOKEN;
  if (!token || request.headers.get("x-brief-token") !== token) {
    return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
  }
  try {
    const result = await createBrief();
    return Response.json({ ok: true, ...result });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
