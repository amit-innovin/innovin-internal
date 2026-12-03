import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { adminOverview } from "@/lib/admin-view";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { sendPush } from "@/lib/push";
import { store } from "@/lib/store";

// Admin check-in reminder: nudges every active employee who hasn't checked in today and isn't on
// leave (once per recipient per day) with an in-app notification + best-effort Web Push.
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  if (!(await readJSON(req))) return badRequest();

  const overview = await adminOverview();
  const targets = overview.people.filter((p) => !p.left && p.today === null);
  const pending = targets.filter((p) => !p.checkinNudged);
  if (pending.length === 0) {
    return NextResponse.json({ nudged: 0, already: targets.length, total: targets.length, pushed: 0 });
  }

  const at = new Date().toISOString();
  const added = await store.addCheckinNudges(
    pending.map((p) => ({ date: overview.today, email: p.email, by: actor.email, at })),
  );
  const pushes = await Promise.all(
    added.map((row) =>
      sendPush(
        { title: "Time to check in", body: "Mark your check-in on Home.", href: "/", tag: `checkin-nudge-${overview.today}` },
        row.email,
      ).catch(() => ({ sent: 0, removed: 0 })),
    ),
  );
  const pushed = pushes.reduce((sum, r) => sum + r.sent, 0);

  return NextResponse.json({
    nudged: added.length,
    already: targets.length - added.length,
    total: targets.length,
    pushed,
  });
}
