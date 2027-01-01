import { NextRequest, NextResponse } from "next/server";
import { currentActor, isAdmin, requestActor } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { FEEDBACK_IDS_COOKIE, longLivedCookie } from "@/lib/cookies";
import { FEEDBACK_MAX, ME_TOO, REPLY_MAX, boardItems, isCategory, isMine, isStatus } from "@/lib/feedback";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { sendPush } from "@/lib/push";
import { picsByEmail } from "@/lib/pictures";
import { id, store } from "@/lib/store";
import { grievanceIdsFromCookie } from "@/lib/submitter";
import { todayIST } from "@/lib/time";
import type { NoticePatch, NoticeRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const denied = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
const gone = () => NextResponse.json({ error: "That feedback is gone" }, { status: 404 });
// The newest 500 items; plenty for an office this size.
const suggestions = () => store.listNotices(500, { kinds: ["suggestion"] });
const deviceIds = (req: NextRequest) => grievanceIdsFromCookie(req.cookies.get(FEEDBACK_IDS_COOKIE)?.value);

// The board: every item with its Me too count and whether you added one. Never an email.
export async function GET(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return denied();
  const [rows, employees] = await Promise.all([suggestions(), store.listEmployees()]);
  const reactions = await store.listNoticeReactions(rows.map((n) => n.id));
  return NextResponse.json({ items: boardItems(rows, reactions, user.email, deviceIds(req), picsByEmail(employees)), admin: await isAdmin() });
}

// { category, body, anonymous } posts an item. Anonymous stores no author and only the day.
export async function POST(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return denied();
  const limited = enforce([["noticeSender", user.email], ["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  if (!isCategory(body.category)) return badRequest("Pick what it's about: Office, Snacks, App or Other");
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text || text.length > FEEDBACK_MAX) return badRequest(`Say what you'd change, in under ${FEEDBACK_MAX.toLocaleString("en-IN")} characters`);
  if (typeof body.anonymous !== "boolean") return badRequest("Choose to post with your name or anonymously");
  const anonymous = body.anonymous;
  const row: NoticeRow = {
    id: id(), kind: "suggestion", title: "", body: text, attribution: "", color: "purple", anonymous,
    authorEmail: anonymous ? null : user.email, authorName: anonymous ? null : user.name,
    // Anonymous: the day only (midnight, office time), as Speak up does, so the time can't be
    // matched against who was around.
    createdAt: anonymous ? new Date(`${todayIST()}T00:00:00+05:30`).toISOString() : new Date().toISOString(),
    category: body.category, status: "open", reply: null, decidedAt: null,
  };
  await store.addNotice(row);
  const res = NextResponse.json({ id: row.id }, { status: 201 });
  // This browser is the only record that an anonymous item is yours.
  if (anonymous) res.cookies.set(FEEDBACK_IDS_COOKIE, JSON.stringify([row.id, ...deviceIds(req)].slice(0, 50)), longLivedCookie);
  return res;
}

// Members: { id } toggles your Me too. Admins: { id, status?, reply? } decides an item.
export async function PATCH(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return denied();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const itemId = str(body?.id);
  if (!body || !itemId) return badRequest();
  const item = (await suggestions()).find((n) => n.id === itemId);
  if (!item) return gone();

  if ("status" in body || "reply" in body) {
    if (!(await isAdmin())) return NextResponse.json({ error: "Only admins can change the status" }, { status: 403 });
    const patch: NoticePatch = {};
    if (body.status !== undefined) {
      if (!isStatus(body.status)) return badRequest("Status is Open, Planned or Done");
      patch.status = body.status;
      // A change to Planned or Done tells the author; going back to Open clears it.
      if (body.status !== item.status) patch.decidedAt = body.status === "open" ? null : new Date().toISOString();
    }
    if (body.reply !== undefined) {
      if (body.reply !== null && typeof body.reply !== "string") return badRequest("Invalid reply");
      patch.reply = typeof body.reply === "string" ? body.reply.trim().slice(0, REPLY_MAX) || null : null;
    }
    if (!(await store.updateNotice(itemId, patch))) return gone();
    // A named author hears about it (a private push is always generic). An anonymous one has
    // no address on file, so they see it in Notifications on the device that posted it.
    if (patch.decidedAt && item.authorEmail) {
      await sendPush({ title: "Your feedback", body: "", href: "/feedback", tag: `feedback-${itemId}` }, item.authorEmail).catch(() => {});
    }
    return NextResponse.json({ ok: true });
  }

  if (isMine(item, user.email, deviceIds(req))) return badRequest("Others can add Me too to your feedback");
  await store.toggleNoticeReaction(itemId, user.email, ME_TOO);
  return NextResponse.json({ ok: true });
}

// Admins: { id } removes an item.
export async function DELETE(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Only admins can remove feedback" }, { status: 403 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const itemId = str(body?.id);
  if (!itemId) return badRequest();
  const item = (await suggestions()).find((n) => n.id === itemId);
  if (!item) return gone();
  await store.deleteNotice(itemId);
  // The Feedback board stores no author, so the row names nobody.
  const actor = await currentActor();
  if (actor) await recordAudit(actor.email, { kind: "feed", what: `removed a Feedback post${item.title ? ` “${item.title}”` : ""}`, from: "On the board", to: "Removed", note: "No author is stored, so nobody is told", link: "/admin/speak-up?view=feedback" });
  return NextResponse.json({ ok: true });
}
