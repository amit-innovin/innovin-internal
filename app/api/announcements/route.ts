import { boardHref } from "@/lib/journey";
import { NextRequest,NextResponse } from "next/server";
import { currentActor, isAdmin } from "@/lib/admin";
import { shortName } from "@/lib/event-view";
import { addDays } from "@/lib/office-days";
import { todayIST, validDate } from "@/lib/time";
import { sendPush } from "@/lib/push";
import { id, store } from "@/lib/store";
import type { AnnouncementRow } from "@/lib/types";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";

// Redirect back to the admin section with a flash key the page turns into a toast.
const back = (done: "posted" | "deleted" | "missing-title" | "bad-pin") =>
  new NextResponse(null, { status: 303, headers: { Location: `/admin?tab=publish&done=${done}#announcements` } });

export async function GET(req:NextRequest) {
  const actor = await currentActor();
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const id=req.nextUrl.searchParams.get("announcement");
  if(id&&id.length>180)return NextResponse.json({error:"Invalid announcement"},{status:400});
  if(id){const row=await store.getAnnouncement(id);return NextResponse.json(row?[noEmail(row)]:[]);}
  const rows = (await store.listAnnouncements(50)).map(noEmail);
  if (actor.role !== "admin") return NextResponse.json(rows);
  return NextResponse.json(await withSeen(rows));
}

// Admins see who has and hasn't read each important announcement (owner decision, 30 Dec), as
// short names of people still here; members never get these. Plus when it was last nudged.
async function withSeen(rows: Omit<AnnouncementRow, "authorEmail">[]) {
  const important = rows.filter((r) => r.important).map((r) => r.id);
  const [acks, employees, nudges] = await Promise.all([
    store.listAnnouncementAcks(important), store.listEmployees(), store.listPublishNudges(addDays(todayIST(), -60)),
  ]);
  const active = employees.filter((e) => !e.leftOn);
  const names = (people: typeof active) => people.map((e) => shortName(e.name, e.email)).sort();
  return rows.map((r) => {
    if (!r.important) return r;
    const read = new Set(acks.filter((a) => a.id === r.id).map((a) => a.email.toLowerCase()));
    const here = active.filter((e) => read.has(e.email.toLowerCase()));
    const last = nudges.filter((n) => n.kind === "announcement" && n.itemId === r.id).at(-1);
    return {
      ...r, seen: here.length,
      seenBy: names(here),
      notYet: names(active.filter((e) => !read.has(e.email.toLowerCase()))),
      lastNudged: last?.at ?? null,
    };
  });
}

// The author's email is kept only to show their picture on the Feed; it never leaves the server.
const noEmail = ({ authorEmail: _email, ...row }: AnnouncementRow) => row;

async function publish(input: { title: string; body: string; tag: string; pinnedUntil: string; important: boolean }) {
  const actor = await currentActor();
  const announcement = await store.addAnnouncement({
    id: id(),
    title: input.title,
    body: input.body,
    tag: input.tag || "Office",
    createdAt: new Date().toISOString(),
    important: input.important,
    authorName: actor?.name || null,
    authorEmail: actor?.email ?? null,
    pinnedUntil: input.pinnedUntil || null,
  });
  // Best-effort: a push that fails must not fail the post. A Feed-only post is quiet.
  if (input.important) await sendPush({ title: input.title, body: input.body.slice(0, 120), href: boardHref(announcement.id), tag: "announcement" }).catch(() => {});
  return noEmail(announcement);
}

// The admin app's JSON variant: { title, body, pinnedUntil?, important? } publishes (important by default);
// { action: "edit", id, title, body } edits; { action: "delete", id } removes.
async function postJSON(req: Request) {
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  if (body.action === "delete") {
    const aid = str(body.id).slice(0, 100);
    if (!aid) return badRequest("Which announcement?");
    await store.deleteAnnouncement(aid);
    return NextResponse.json({ ok: true });
  }
  const title = str(body.title).trim().slice(0, 120);
  if (!title) return badRequest("Give it a title");
  if (body.action === "edit") {
    const aid = str(body.id).slice(0, 100);
    const text = str(body.body).trim().slice(0, 500);
    if (!aid) return badRequest("Which announcement?");
    if (!text) return badRequest("Write the message");
    const current = await store.getAnnouncement(aid);
    if (!current) return NextResponse.json({ error: "That announcement was deleted" }, { status: 404 });
    // An edited important announcement pops up again for everyone, so its readers start over.
    const row = await store.editAnnouncement(aid, { title, body: text, editedAt: new Date().toISOString() }, !!current.important);
    if (!row) return NextResponse.json({ error: "That announcement was deleted" }, { status: 404 });
    return NextResponse.json(noEmail(row));
  }
  if (body.important !== undefined && typeof body.important !== "boolean") return badRequest();
  const pinnedUntil = str(body.pinnedUntil).trim().slice(0, 10);
  if (pinnedUntil && (!validDate(pinnedUntil) || pinnedUntil < todayIST())) return badRequest("Pick today or a later date");
  const announcement = await publish({ title, body: str(body.body).trim().slice(0, 500), tag: str(body.tag).trim().slice(0, 30), pinnedUntil, important: body.important !== false });
  return NextResponse.json(announcement, { status: 201 });
}

// Admin-only. Plain form post: `_action=delete` removes, otherwise creates. JSON bodies go to postJSON.
export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  if (req.headers.get("content-type")?.includes("application/json")) return postJSON(req);

  const form = await req.formData();
  const text = (key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max);

  if (form.get("_action") === "delete") {
    await store.deleteAnnouncement(text("id", 100));
    return back("deleted");
  }

  const title = text("title", 120);
  if (!title) return back("missing-title");
  const body = text("body", 500);
  const pinnedUntil = text("pinnedUntil", 10);
  // Every announcement is shown once as a dialog (owner ruling). An optional pin keeps it at the
  // top of the Feed until that day, so a pin date must be today or later.
  if (pinnedUntil && (!validDate(pinnedUntil) || pinnedUntil < todayIST())) return back("bad-pin");
  await publish({ title, body, tag: text("tag", 30), pinnedUntil, important: true });
  return back("posted");
}
