import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { adminOverview } from "@/lib/admin-view";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { sendPush } from "@/lib/push";
import { store } from "@/lib/store";

// Admin check-in reminder: nudges every active employee who hasn't checked in today and isn't on
// leave (once per recipient per day) with an in-app notification + best-effort Web Push.
// { email } nudges just that person (Admin Today's per-person Nudge); {} nudges everyone not in.
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  if (body.email !== undefined && typeof body.email !== "string") return badRequest("Who should be nudged?");
  const one = typeof body.email === "string" ? body.email.trim().toLowerCase() : null;

  const overview = await adminOverview();
  const notIn = overview.people.filter((p) => !p.left && p.today === null);
  let targets = notIn;
  if (one) {
    const person = overview.people.find((p) => p.email.toLowerCase() === one && !p.left);
    if (!person) return NextResponse.json({ error: "Person not found" }, { status: 404 });
    if (person.today !== null) return NextResponse.json({ error: `${person.name.split(/\s+/)[0]} is already ${person.today === "leave" ? "on leave" : "marked"} today`, code: "marked" }, { status: 409 });
    if (person.checkinNudged) return NextResponse.json({ error: `${person.name.split(/\s+/)[0]} was already nudged today`, code: "already" }, { status: 409 });
    targets = [person];
  }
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
