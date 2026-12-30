import { eventHref } from "@/lib/journey";
import { NextRequest, NextResponse } from "next/server";
import { isAdmin, requestActor } from "@/lib/admin";
import { USER_COOKIE, verifyUserSession } from "@/lib/auth";
import { fmtShortDate } from "@/lib/format";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { sendPush } from "@/lib/push";
import { calendarConfigured, mayExist, removeInvite, sendInvite, updateInvite } from "@/lib/calendar";
import { id, store } from "@/lib/store";
import { accountRef } from "@/lib/submitter";
import { addDays } from "@/lib/office-days";
import { todayIST, validDate } from "@/lib/time";
import type { EventCategory, EventRow } from "@/lib/types";
import { eventEnd, HOUR, MAX_EVENT_MS, validEnd } from "@/lib/event-rules";
import { eventViews } from "@/lib/event-view";

const CATEGORIES: EventCategory[] = ["sports", "arts", "culture", "learning", "social", "company"];

// datetime-local values are wall time in IST — the office's timezone.
const istToIso = (local: string) => {
  const [datePart, timePart] = local.split("T");
  if (!datePart || !timePart || !validDate(datePart) || !/^\d{2}:\d{2}(:\d{2})?$/.test(timePart)) return null;
  const ms = Date.parse(`${local}+05:30`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

// An optional end time on the same form. undefined: none given; null: invalid.
const endFrom = (raw: unknown, startsAt: string): string | null | undefined => {
  const local = str(raw);
  if (!local) return undefined;
  const iso = istToIso(local);
  return iso && validEnd(startsAt, iso) ? iso : null;
};

const flash = (done: string) =>
  new NextResponse(null, { status: 303, headers: { Location: `/admin?tab=publish&done=${done}#events` } });

// Verified employees only. Upcoming events (default; in-progress ones too) or ?when=past (last 90
// days), or one ?event=id with who's coming. Everyone sees going counts and names (owner decision,
// 10 Dec); admins also see whether each event's Google invite went out.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const now = Date.now();
  const focused = req.nextUrl.searchParams.get("event");
  if (focused && focused.length > 180) return badRequest("Invalid event");
  const past = req.nextUrl.searchParams.get("when") === "past";
  let rows: EventRow[];
  if (focused) {
    const target = await store.getEvent(focused);
    rows = target ? [target] : [];
  } else if (past) {
    rows = (await store.listEvents(new Date(now - 90 * 24 * HOUR).toISOString(), 500)).filter((e) => Date.parse(eventEnd(e)) <= now).reverse();
  } else {
    // Every upcoming event (an office has a handful): a later one must not drop off Publish.
    rows = (await store.listEvents(new Date(now - MAX_EVENT_MS).toISOString(), 200)).filter((e) => Date.parse(eventEnd(e)) > now);
  }
  const [rsvps, employees, invites] = await Promise.all([store.listRsvpsFor(rows.map((r) => r.id)), store.listEmployees(), store.listEventInvites()]);
  const admin = actor.role === "admin";
  const inviteRows = new Map(invites.map((i) => [i.eventId, i]));
  const views = eventViews({
    events: rows, rsvps, employees, viewer: actor.email, viewerRef: accountRef(`rsvp:${actor.email}`), admin, now,
    // Admins' Publish lists show the Going / Not going / No answer names of every event (names are
    // public by owner decision; members get them on an event's own page).
    inCalendar: new Set(invites.filter((i) => i.state === "sent").map((i) => i.eventId)), detail: !!focused || admin,
  });
  if (!admin) return NextResponse.json(views);
  const nudges = (await store.listPublishNudges(addDays(todayIST(), -60))).filter((n) => n.kind === "event");
  return NextResponse.json(views.map((v) => {
    const invite = inviteRows.get(v.id);
    return { ...v, invite: invite ? (invite.state === "failed" && mayExist(invite) ? "stale" : invite.state) : null, lastNudged: nudges.filter((n) => n.itemId === v.id).at(-1)?.at ?? null };
  }));
}

// Admin-only. Plain form post: `_action=delete` removes, otherwise creates.
export async function POST(req: Request) {
  if (req.headers.get("content-type")?.includes("application/json")) {
    const { cookies } = await import("next/headers");
    const session = verifyUserSession((await cookies()).get(USER_COOKIE)?.value);
    if (!session) return NextResponse.json({ error: "Sign in to publish an event" }, { status: 401 });
    // Events are published by admins (prototype composer: "Events and announcements are posted by admins").
    if (!(await isAdmin())) return NextResponse.json({ error: "Only admins publish events" }, { status: 401 });
    const limited = enforce([["writeIp", clientIp(req)]]);
    if (limited) return limited;
    const body = await readJSON(req);
    if (!body) return badRequest();
    // { action: "delete", id }: removed without a notification (Cancel tells people).
    if (body.action === "delete") {
      const eid = str(body.id).slice(0, 100);
      if (!eid) return badRequest("Which event?");
      // An invite still in people's calendars must come out first, or nobody could ever remove it.
      if (!(await removeInvite(eid, false).catch(() => false))) return NextResponse.json({ error: "Couldn't remove the Google invite. Try again, or cancel the event instead." }, { status: 502 });
      await store.deleteEvent(eid);
      return NextResponse.json({ ok: true });
    }
    const title = str(body.title).trim();
    const startsAt = istToIso(str(body.startsAt));
    const category = str(body.category) as EventCategory;
    if (!title || title.length > 120 || !startsAt || !CATEGORIES.includes(category)) return badRequest("Enter a title, valid time and category");
    if (Date.parse(startsAt) < Date.now() - 60000) return badRequest("Choose a future event time");
    const endsAt = endFrom(body.endsAt, startsAt);
    if (endsAt === null) return badRequest("End it after it starts, within 16 hours");
    const event = await store.addEvent({ id: id(), title, startsAt, endsAt: endsAt ?? null, category, body: str(body.body).trim().slice(0, 500), location: str(body.location).trim().slice(0, 80), createdBy: session.email, createdAt: new Date().toISOString() });
    await sendPush({title:"New team event",body:"Open the app for details.",href:eventHref(event.id),tag:`event-${event.id}`}).catch(()=>{});
    // Google Calendar invites from this admin's calendar. Best-effort: the event is published either way.
    const invite = body.invite === true && calendarConfigured() ? (await sendInvite(event, session.email).catch(() => null))?.state ?? "failed" : null;
    return NextResponse.json({ ok: true, event: { id: event.id }, invite }, { status: 201 });
  }
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const form = await req.formData();
  const text = (key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max);

  if (form.get("_action") === "delete") {
    if (!(await removeInvite(text("id", 100), false).catch(() => false))) return flash("invalid-event");
    await store.deleteEvent(text("id", 100));
    return flash("event-deleted");
  }

  const title = text("title", 120);
  const category = text("category", 20) as EventCategory;
  const startsAt = istToIso(text("startsAt", 20));
  if (!title) return flash("missing-title");
  if (!startsAt || !CATEGORIES.includes(category) || Date.parse(startsAt)<Date.now()-60000) return flash("invalid-event");

  const location = text("location", 80);
  const published = await store.addEvent({
    id: id(),
    title,
    body: text("body", 500),
    category,
    startsAt,
    location,
    createdBy: "admin",
    createdAt: new Date().toISOString(),
  });
  // Best-effort: a push that fails must not fail the publish.
  await sendPush({
    title,
    body: `${fmtShortDate(startsAt)}${location ? ` · ${location}` : ""}`,
    href: eventHref(published.id),
    tag: "event",
  }).catch(() => {});
  return flash("event-posted");
}

// RSVP toggle — verified employees only.
export async function PATCH(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const limited = enforce([
    ["rsvpDevice", actor.email],
    ["writeIp", clientIp(req)],
  ]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  if(body.action==="update")return manageEvent(req,body,false);
  const eventId = str(body.eventId).trim();
  // true: going; false: not this time; null: take the answer back (Undo of a first answer).
  const going = body.going === null ? null : body.going === true ? true : body.going === false ? false : undefined;
  if (!eventId || going === undefined) return badRequest();
  const event = await store.getEvent(eventId);
  if (!event) return NextResponse.json({ error: "Event not found" }, { status: 404 });
  if(event.cancelledAt)return NextResponse.json({error:"This event has been cancelled"},{status:409});
  if(Date.parse(eventEnd(event))<=Date.now())return NextResponse.json({error:"This event has ended"},{status:409});

  const savedRsvp=await store.setRsvp(eventId, accountRef(`rsvp:${actor.email}`), actor.email, going);
  if(!savedRsvp)return NextResponse.json({error:"The event was cancelled or removed. Refresh the event list."},{status:409});
  return NextResponse.json({ going, count: (await store.rsvpCounts([eventId]))[eventId] ?? 0 });
}

// Admin edits and cancellation preserve the shared event and its existing RSVPs.
async function manageEvent(req: NextRequest, body: Record<string,unknown>, cancel: boolean) {
  const actor = await requestActor(req);
  if(!actor)return NextResponse.json({error:"Sign in to manage an event"},{status:401});
  if(actor.role !== "admin")return NextResponse.json({error:"Only admins can change this event"},{status:403});
  const row=await store.getEvent(str(body.id));
  if(!row)return NextResponse.json({error:"Event not found"},{status:404});
  if(row.cancelledAt || Date.parse(row.startsAt)<=Date.now())return NextResponse.json({error:"Cancelled or past events cannot be changed"},{status:409});
  const expected=str(body.expectedUpdatedAt);
  if(!expected || !Number.isFinite(Date.parse(expected)))return badRequest("Reload this event before changing it");
  const title=cancel?row.title:str(body.title).trim(), category=cancel?row.category:str(body.category) as EventCategory;
  const startsAt=cancel?row.startsAt:istToIso(str(body.startsAt));
  if(!title || title.length>120 || !startsAt || !CATEGORIES.includes(category) || (!cancel && Date.parse(startsAt)<=Date.now()))return badRequest("Enter a title, future IST time and category");
  const endsAt=cancel?row.endsAt??null:endFrom(body.endsAt,startsAt);
  if(endsAt===null&&!cancel&&str(body.endsAt))return badRequest("End it after it starts, within 16 hours");
  const updatedAt=new Date(Math.max(Date.now(),Date.parse(expected)+1)).toISOString();
  const patch={title,category,startsAt,endsAt:endsAt??null,body:cancel?row.body:str(body.body).trim().slice(0,500),location:cancel?row.location:str(body.location).trim().slice(0,80),...(cancel?{cancelledAt:updatedAt}:{})};
  const changed=await store.updateEvent(row.id,expected,patch,updatedAt);
  if(!changed)return NextResponse.json({error:"This event changed in another tab. Reload before editing."},{status:409});
  // The Google invite follows; say so when it couldn't (Send again on Publish finishes it).
  const invited = await store.getEventInvite(row.id);
  const followed = !invited ? null : cancel ? await removeInvite(row.id, true).catch(() => false) : (await updateInvite(changed).catch(() => null))?.state === "sent";
  const attendees=(await store.listRsvps(row.id)).filter(r=>r.going);
  await Promise.all([...new Set(attendees.flatMap(r=>r.email?[r.email]:[]))].map(email=>sendPush({title:cancel?"An event was cancelled":"An event was updated",body:"Open the app for the latest details.",href:eventHref(row.id),tag:`event-${row.id}`},email).catch(()=>{})));
  return NextResponse.json({ok:true,event:changed,invite:followed===null?null:followed?"sent":"stale"});
}
export async function DELETE(req: NextRequest) {
  const limited=enforce([["writeIp",clientIp(req)]]);if(limited)return limited;
  const body=await readJSON(req);if(!body)return badRequest();
  return manageEvent(req,body,true);
}
