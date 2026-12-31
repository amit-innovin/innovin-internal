import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { boardHref, eventHref } from "@/lib/journey";
import { popsUp, validItemId } from "@/lib/publish";
import { sendPush } from "@/lib/push";
import { store } from "@/lib/store";
import { todayIST } from "@/lib/time";

// Publish's "Nudge the N": { kind: "announcement", id } reminds everyone who hasn't read an important
// announcement; { kind: "event", id } asks everyone who hasn't answered an upcoming event. Once per
// item per day. The bell item is derived (lib/notifications.ts) and goes once they've done it.
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body || (body.kind !== "announcement" && body.kind !== "event") || !validItemId(body.id)) return badRequest();
  const kind: "announcement" | "event" = body.kind;
  const itemId: string = body.id;
  const now = Date.now();
  const today = todayIST();
  const active = (await store.listEmployees()).filter((e) => !e.leftOn);

  let done: Set<string>;
  let href: string;
  if (kind === "announcement") {
    const a = await store.getAnnouncement(itemId);
    if (!a) return NextResponse.json({ error: "That announcement was deleted" }, { status: 404 });
    if (!popsUp(a, today, now)) return NextResponse.json({ error: "Only an important announcement that still pops up can be nudged", code: "not-showing" }, { status: 409 });
    done = new Set((await store.listAnnouncementAcks([itemId])).map((r) => r.email.toLowerCase()));
    href = boardHref(itemId);
  } else {
    const e = await store.getEvent(itemId);
    if (!e) return NextResponse.json({ error: "That event was deleted" }, { status: 404 });
    if (e.cancelledAt || Date.parse(e.startsAt) <= now) return NextResponse.json({ error: "Only an upcoming event can be nudged", code: "not-upcoming" }, { status: 409 });
    done = new Set((await store.listRsvps(itemId)).flatMap((r) => (r.email ? [r.email.toLowerCase()] : [])));
    href = eventHref(itemId);
  }
  const targets = active.filter((p) => !done.has(p.email.toLowerCase()));
  if (!targets.length) return NextResponse.json({ error: kind === "announcement" ? "Everyone has read it" : "Everyone has answered", code: "nobody" }, { status: 409 });
  if (!(await store.addPublishNudge({ kind, itemId, date: today, by: actor.email, at: new Date(now).toISOString() }))) {
    return NextResponse.json({ error: "Already nudged today", code: "already" }, { status: 409 });
  }
  // Best effort. A push to one person never shows what it's about (lib/push.ts), only "check your updates".
  const message = kind === "announcement"
    ? { title: "1 announcement to read", body: "Open Inhouse to read it.", href, tag: `nudge-${itemId}` }
    : { title: "Are you going?", body: "Open Inhouse to answer.", href, tag: `nudge-${itemId}` };
  await Promise.allSettled(targets.map((p) => sendPush(message, p.email)));
  return NextResponse.json({ nudged: targets.length });
}
