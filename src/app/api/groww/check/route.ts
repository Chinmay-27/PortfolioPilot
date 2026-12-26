import { todayIso } from "@/lib/data";
import { marketClosedReason } from "@/lib/calendar";
import { GROWW_APPROVE_URL, growwConfigured, readBrokerState, syncGroww } from "@/lib/groww";

/**
 * For the pre-market reminder job (scripts/groww-reminder.sh): tries a Groww sync now and says
 * whether today's API access still needs approving, so it can be done before the 08:20 brief.
 * Requires the BRIEF_TRIGGER_TOKEN from .env.
 */
export async function POST(request: Request) {
  const token = process.env.BRIEF_TRIGGER_TOKEN;
  if (!token || request.headers.get("x-brief-token") !== token) {
    return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
  }
  if (!growwConfigured()) return Response.json({ ok: true, skipped: "Groww isn't set up" });
  const closed = marketClosedReason(todayIso());
  if (closed) return Response.json({ ok: true, skipped: `market closed (${closed})` });

  await syncGroww({ force: true });
  const error = readBrokerState()?.lastError ?? null;
  return Response.json({ ok: true, synced: error === null, error, approveUrl: GROWW_APPROVE_URL });
}
