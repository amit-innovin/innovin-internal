import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { applyDayFix } from "@/lib/fixes";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

// An admin decides a member's request to fix a past day: { id, action: "approve" | "decline", note? }.
// Approving changes the day first; the request stays pending if that is refused.
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const id = str(body?.id), action = body?.action, note = str(body?.note).trim();
  if (!id || (action !== "approve" && action !== "decline")) return badRequest("Choose approve or decline");
  if (action === "decline" && (note.length < 1 || note.length > 300)) return badRequest("Add a note for the person");
  const fix = await store.getFixRequest(id);
  if (!fix) return NextResponse.json({ error: "Request not found" }, { status: 404 });
  if (fix.status !== "pending") return NextResponse.json({ error: "Someone already decided this" }, { status: 409 });
  if (action === "approve") {
    const applied = await applyDayFix({ email: fix.email, date: fix.date, mode: fix.to, by: actor.email });
    if (!applied.ok) return NextResponse.json({ error: applied.error, ...(applied.code ? { code: applied.code } : {}) }, { status: applied.status });
  }
  const decided = await store.decideFixRequest(id, "pending", { status: action === "approve" ? "approved" : "declined", note: action === "decline" ? note : "", decidedBy: actor.email, decidedAt: new Date().toISOString() });
  if (!decided) return NextResponse.json({ error: "Someone already decided this" }, { status: 409 });
  return NextResponse.json({ ok: true });
}
