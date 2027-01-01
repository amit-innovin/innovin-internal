import { NextRequest, NextResponse } from "next/server";
import { isAdmin, requestActor } from "@/lib/admin";
import { auditName, recordAudit } from "@/lib/audit";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { NOTICE_REACTIONS, feedNotices, noticeBoard } from "@/lib/notices";
import { sendPush } from "@/lib/push";
import { id, store } from "@/lib/store";
import { todayIST, validDate } from "@/lib/time";
import { celebrationsFor } from "@/lib/member-features";
import type { NoticeRow, Occasion } from "@/lib/types";
import { alreadyWished, isOccasion } from "@/lib/wishes";
import { zohoPeople } from "@/lib/zoho-people";

const denied = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
const COLORS = ["yellow", "peach", "blue", "green", "purple"];
const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function GET(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return denied();
  return NextResponse.json(await noticeBoard(user.email));
}

// A Feed post by anyone: a quote or feedback note (optionally anonymous, optionally with a
// photo), a kudos for a colleague, or a poll.
export async function POST(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return denied();
  const limited = enforce([["noticeSender", user.email], ["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  const kind = str(body.kind) as NoticeRow["kind"];
  const text = typeof body.body === "string" ? body.body.trim() : "";
  const base: NoticeRow = { id: id(), kind, title: "", body: text, attribution: "", color: "purple", anonymous: false, authorEmail: user.email, authorName: user.name, createdAt: new Date().toISOString() };

  if (kind === "quote" || kind === "feedback") {
    if (!text || text.length > 2000) return badRequest("Choose a note type and write a note under 2,000 characters");
    if (!COLORS.includes(str(body.color)) || typeof body.anonymous !== "boolean") return badRequest("Choose a note color and author visibility");
    if (str(body.title).length > 120 || str(body.attribution).length > 120) return badRequest("Keep titles and attributions under 120 characters");
    const image = str(body.image);
    if (image && (!IMAGE_DATA_URL.test(image) || image.length > 700_000)) return badRequest("Photos must be a JPEG, PNG or WebP under about 500 KB");
    await store.addNotice({ ...base, title: str(body.title).trim(), attribution: str(body.attribution).trim(), color: str(body.color) as NoticeRow["color"], anonymous: body.anonymous, image: image || null,
      // The store drops these too; clear them here so the author never leaves this handler.
      ...(body.anonymous ? { authorEmail: null, authorName: null } : {}) });
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  if (kind === "kudos") {
    const to = str(body.toEmail).trim().toLowerCase();
    if (!text || text.length > 500) return badRequest("Say what they did, in under 500 characters");
    if (to === user.email) return badRequest("Kudos are for someone else");
    const recipient = to ? await store.getEmployee(to) : null;
    if (!recipient) return badRequest("Choose who the kudos is for");
    // A wish from today's celebration card stays private. It's only accepted when that person
    // really has that celebration today, so "occasion" can't be used to hide an ordinary kudos.
    let occasion: Occasion | null = null;
    if (body.occasion !== undefined && body.occasion !== null) {
      const wanted = body.occasion;
      if (!isOccasion(wanted)) return badRequest("Unknown occasion");
      const today = todayIST();
      const [employees, zoho] = await Promise.all([store.listEmployees(), zohoPeople()]);
      const celebrating = celebrationsFor(employees, today, zoho).some((c) => c.today && c.type === wanted && c.email.toLowerCase() === recipient.email.toLowerCase());
      if (!celebrating) return badRequest(wanted === "birthday" ? "It isn't their birthday today" : "It isn't their work anniversary today");
      const sent = await store.listNotices(500, { kinds: ["kudos"], occasion: "only" });
      if (alreadyWished(sent, user.email, recipient.email, wanted, today)) return NextResponse.json({ error: "You've already sent them a wish today", code: "already" }, { status: 409 });
      occasion = wanted;
    }
    await store.addNotice({ ...base, toEmail: recipient.email, toName: recipient.name || recipient.email, ...(occasion ? { occasion } : {}) });
    // A push to one person is always sent as a generic "open the app" (lib/push.ts), so a wish's
    // text never sits on a lock screen.
    await sendPush(occasion
      ? { title: "A wish for you", body: text.slice(0, 90), href: "/notifications", tag: `wishes-${occasion}` }
      : { title: `Kudos from ${user.name.split(" ")[0]}`, body: text.slice(0, 90), href: "/feed?filter=kudos", tag: `kudos-${base.id}` }, recipient.email).catch(() => {});
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  if (kind === "poll") {
    const question = str(body.title).trim();
    const options = Array.isArray(body.options) ? body.options.map((o) => str(o).trim()).filter(Boolean) : [];
    const closes = str(body.closesOn);
    const today = todayIST();
    if (!question || question.length > 140) return badRequest("Ask a question in under 140 characters");
    if (options.length < 2 || options.length > 6 || options.some((o) => o.length > 60) || new Set(options.map((o) => o.toLowerCase())).size !== options.length) return badRequest("Give 2 to 6 different options, each under 60 characters");
    if (!validDate(closes) || closes < today || closes > addDays(today, 30)) return badRequest("Choose a closing day within the next 30 days");
    // Voting stays open until the end of the closing day, office time.
    const closesAt = new Date(Date.parse(`${closes}T23:59:59+05:30`)).toISOString();
    await store.addNotice({ ...base, title: question, options, closesAt });
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  return badRequest("Choose quote, feedback, kudos or poll");
}

// { id, emoji } toggles a reaction; { id, vote: number | null } votes in a poll.
export async function PATCH(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return denied();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body || !str(body.id)) return badRequest();
  if ("vote" in body) {
    const poll = (await store.listNotices(500, { kinds: ["poll"] })).find((n) => n.id === str(body.id));
    if (!poll) return NextResponse.json({ error: "Poll no longer exists" }, { status: 404 });
    if (poll.closesAt && Date.parse(poll.closesAt) < Date.now()) return NextResponse.json({ error: "This poll has closed" }, { status: 409 });
    const vote = body.vote;
    if (vote !== null && !(Number.isInteger(vote) && (vote as number) >= 0 && (vote as number) < (poll.options?.length ?? 0))) return badRequest("Choose one of the poll's options");
    await store.votePoll(poll.id, user.email, vote as number | null);
    return NextResponse.json({ ok: true });
  }
  if (!NOTICE_REACTIONS.includes(body.emoji as typeof NOTICE_REACTIONS[number])) return badRequest("Choose a supported reaction");
  // Only Feed posts take reactions. Private wishes and Feedback items, however old, aren't on the
  // Feed (Feedback's "Me too" goes through /api/feedback, which checks it isn't your own item).
  if (!(await feedNotices(500)).some((n) => n.id === str(body.id))) return NextResponse.json({ error: "Note no longer exists" }, { status: 404 });
  const found = await store.toggleNoticeReaction(str(body.id), user.email, str(body.emoji));
  return found ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Note no longer exists" }, { status: 404 });
}

export async function DELETE(req: NextRequest) {
  if (!(await requestActor(req))) return denied();
  if (!(await isAdmin())) return NextResponse.json({ error: "Only administrators can remove board posts" }, { status: 403 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const noticeId = str(body?.id);
  if (!noticeId) return badRequest();
  const [post, reports] = await Promise.all([store.listNotices(1000).then((all) => all.find((n) => n.id === noticeId)), store.countNoticeReports()]);
  const deleted = await store.deleteNotice(noticeId);
  if (deleted && post) {
    const actor = await requestActor(req);
    const by = post.anonymous || !post.authorEmail ? null : post.authorEmail;
    const n = reports[noticeId] ?? 0;
    if (actor) await recordAudit(actor.email, { kind: "feed", about: by, what: `removed ${by ? `${await auditName(by)}’s` : "an anonymous"} Feed post${post.title ? ` “${post.title}”` : ""}`, from: `On the Feed${n ? ` · ${n} ${n === 1 ? "report" : "reports"}` : ""}`, to: "Removed", note: n ? "Reporters aren’t told who decided" : "", link: "/admin/speak-up" });
  }
  return NextResponse.json({ ok: deleted }, { status: deleted ? 200 : 404 });
}
