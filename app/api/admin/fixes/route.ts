import { NextRequest, NextResponse } from "next/server";
import { modeWord } from "@/lib/admin-people";
import { auditName, recordAudit } from "@/lib/audit";
import { fmtShortDate } from "@/lib/format";
import { currentActor } from "@/lib/admin";
import { applyDayFix, FIX_NOTE_MAX } from "@/lib/fixes";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { sendPush } from "@/lib/push";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

// An admin decides a member's request to fix a past day: { id, action: "approve" | "decline", note? }.
// Approving changes the day first; the request stays pending if that is refused. Decided once.
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const fixId = str(body?.id), action = body?.action, note = str(body?.note).trim();
  if (!fixId || (action !== "approve" && action !== "decline")) return badRequest("Choose approve or decline");
  if (action === "decline" && (note.length < 1 || note.length > FIX_NOTE_MAX)) return badRequest("Add a note for the person");
  const fix = await store.getFixRequest(fixId);
  if (!fix) return NextResponse.json({ error: "Request not found" }, { status: 404 });
  if (fix.status !== "pending") return NextResponse.json({ error: "Someone already decided this" }, { status: 409 });
  let before: "office" | "remote" | null = null;
  if (action === "approve") {
    const applied = await applyDayFix({ email: fix.email, date: fix.date, mode: fix.to, by: actor.email });
    if (!applied.ok) return NextResponse.json({ error: applied.error, ...(applied.code ? { code: applied.code } : {}) }, { status: applied.status });
    before = applied.before;
  }
  const decided = await store.decideFixRequest(fixId, "pending", { status: action === "approve" ? "approved" : "declined", note: action === "decline" ? note : "", decidedBy: actor.email, decidedAt: new Date().toISOString() });
  if (!decided) return NextResponse.json({ error: "Someone already decided this" }, { status: 409 });
  const name = await auditName(fix.email);
  await recordAudit(actor.email, action === "approve"
    ? { kind: "fix", about: fix.email, what: `fixed ${name}’s attendance for ${fmtShortDate(fix.date)}`, from: modeWord(before), to: modeWord(fix.to), note: "They asked for it · they were told", link: `/admin/people?person=${encodeURIComponent(fix.email)}&month=${fix.date.slice(0, 7)}` }
    : { kind: "fix", about: fix.email, what: `declined ${name}’s fix for ${fmtShortDate(fix.date)}`, from: `Asked: ${modeWord(fix.to)}`, to: "Declined", note: `Reason: “${note}”`, link: `/admin/people?person=${encodeURIComponent(fix.email)}&month=${fix.date.slice(0, 7)}` });
  // The push says nothing private (lib/push.ts sends one person a generic line); the bell has the detail.
  await sendPush({ title: "Days", body: "", href: `/days?month=${fix.date.slice(0, 7)}&day=${fix.date}`, tag: `fix-${fix.id}` }, fix.email).catch(() => {});
  return NextResponse.json({ ok: true });
}
