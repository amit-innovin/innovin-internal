import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { applyDayFix } from "@/lib/fixes";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { validDate } from "@/lib/time";

// An admin fixes anyone's day, any day up to today. No location check; every change is
// logged with the admin's email ("Every change you make is logged with your name").
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const email = str(body?.email).trim().toLowerCase(), date = str(body?.date);
  const mode = body?.mode === "office" ? "office" : body?.mode === "remote" ? "remote" : body?.mode === "none" ? null : undefined;
  if (!email || !validDate(date) || mode === undefined) return badRequest("Pick a person, a day and in office, remote or not in office");
  const result = await applyDayFix({ email, date, mode, by: actor.email });
  if (!result.ok) return NextResponse.json({ error: result.error, ...(result.code ? { code: result.code } : {}) }, { status: result.status });
  return NextResponse.json({ ok: true });
}
