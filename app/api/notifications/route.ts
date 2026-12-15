import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { FEEDBACK_IDS_COOKIE, GRIEVANCE_IDS_COOKIE, longLivedCookie, NOTIFICATIONS_SEEN_COOKIE } from "@/lib/cookies";
import { enforce } from "@/lib/guard";
import { clientIp } from "@/lib/http";
import { feedFor, unreadCount } from "@/lib/notifications";
import { grievanceIdsFromCookie, grievancesFromIds } from "@/lib/submitter";

export const dynamic = "force-dynamic";

// The feed, plus how much of it is new. "Last seen" is a cookie rather than a stored column so
// it works for unsigned devices too, and so nothing about read state needs a schema.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  const grievances = await grievancesFromIds(grievanceIdsFromCookie(req.cookies.get(GRIEVANCE_IDS_COOKIE)?.value), 10);
  const feedbackIds = grievanceIdsFromCookie(req.cookies.get(FEEDBACK_IDS_COOKIE)?.value);
  const items = await feedFor({ email: actor?.email ?? null, grievances, feedbackIds, now: Date.now() });
  const lastSeen = req.cookies.get(NOTIFICATIONS_SEEN_COOKIE)?.value ?? null;

  // Grievance bodies are the submitter's own words coming back to their own device; no
  // submitter refs are ever included.
  return NextResponse.json({ items, unread: unreadCount(items, lastSeen), lastSeen });
}

// Marks everything currently visible as read.
export async function POST(req: NextRequest) {
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const res = NextResponse.json({ ok: true });
  res.cookies.set(NOTIFICATIONS_SEEN_COOKIE, new Date().toISOString(), longLivedCookie);
  return res;
}
