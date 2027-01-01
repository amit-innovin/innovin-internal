import { NextRequest, NextResponse } from "next/server";
import { modeWord } from "@/lib/admin-people";
import { auditName, recordAudit } from "@/lib/audit";
import { fmtShortDate } from "@/lib/format";
import { currentActor } from "@/lib/admin";
import { applyDayFix, validCheckInTime } from "@/lib/fixes";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { validDate } from "@/lib/time";

// An admin fixes anyone's day, any day up to today: { email, date, mode: "office" | "remote" | "none", checkInTime? }.
// No location check; every change is logged with the admin's email ("Every change you make is
// logged with your name"). The same write approves a member's fix request (lib/fixes.ts).
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const email = str(body?.email).trim().toLowerCase(), date = str(body?.date);
  const mode = body?.mode === "office" ? "office" : body?.mode === "remote" ? "remote" : body?.mode === "none" ? null : undefined;
  if (!email || !validDate(date) || mode === undefined) return badRequest("Pick a person, a day and in office, remote or not in office");
  const checkInTime = body?.checkInTime === undefined || body?.checkInTime === null || body?.checkInTime === "" ? null : str(body.checkInTime).trim();
  if (checkInTime && !validCheckInTime(checkInTime)) return badRequest("Enter valid times as HH:MM");
  const result = await applyDayFix({ email, date, mode, by: actor.email, checkInTime });
  if (!result.ok) return NextResponse.json({ error: result.error, ...(result.code ? { code: result.code } : {}) }, { status: result.status });
  if (result.before !== mode) {
    const name = await auditName(email);
    await recordAudit(actor.email, { kind: "fix", about: email, what: `fixed ${name}’s attendance for ${fmtShortDate(date)}`, from: modeWord(result.before), to: modeWord(mode), link: `/admin/people?person=${encodeURIComponent(email)}&month=${date.slice(0, 7)}` });
  }
  return NextResponse.json({ ok: true });
}
