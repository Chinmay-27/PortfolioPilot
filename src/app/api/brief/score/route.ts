import { scoreBriefs } from "@/lib/brief";

/**
 * Grades finished briefs for the after-close job (scripts/close-review.sh) and returns a
 * one-line summary of the latest. Requires the BRIEF_TRIGGER_TOKEN from .env.
 */
export async function POST(request: Request) {
  const token = process.env.BRIEF_TRIGGER_TOKEN;
  if (!token || request.headers.get("x-brief-token") !== token) {
    return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
  }
  try {
    return Response.json({ ok: true, ...(await scoreBriefs()) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
