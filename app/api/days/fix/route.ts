import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { closedMap, daysView, dayMode } from "@/lib/days";
import { FIX_REASONS, fixProblem } from "@/lib/fixes";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { isWorkingDay } from "@/lib/leave";
import { id, store } from "@/lib/store";
import { todayIST, validDate } from "@/lib/time";
import type { FixReason } from "@/lib/types";
import { zohoYearHolidays } from "@/lib/zoho-sync";

export const dynamic = "force-dynamic";

const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });

// Asks an admin to fix one of your own past days, or to mark you in the office today: { date, to: "office" | "remote", reason }.
// What is recorded comes from the server, never the client.
export async function POST(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const date = str(body?.date), reason = str(body?.reason);
  const to = body?.to === "office" ? "office" : body?.to === "remote" ? "remote" : null;
  if (!to || !validDate(date) || !Object.hasOwn(FIX_REASONS, reason)) return badRequest("Pick a day, where you were and a reason");
  const email = session.email.toLowerCase();
  const recorded = dayMode(await store.getAttendance(email, date));
  const problem = fixProblem({ date, today: todayIST(), to, recorded });
  if (problem) return badRequest(problem);
  const [closed, holidays] = await Promise.all([closedMap(date, date), zohoYearHolidays(Number(date.slice(0, 4)))]);
  if (to === "office" && closed.has(date)) return badRequest("The office is closed that day");
  if (!isWorkingDay(date, closed, holidays)) return badRequest("That's not a working day");
  const row = await store.addFixRequest({ id: id(), email, date, from: recorded, to, reason: reason as FixReason, status: "pending", note: "", decidedBy: null, decidedAt: null, createdAt: new Date().toISOString() });
  if (!row) return NextResponse.json({ error: "You've already asked to fix this day" }, { status: 409 });
  return NextResponse.json(await daysView(email, date.slice(0, 7)), { status: 201 });
}

// Withdraws your own pending request: { id }.
export async function DELETE(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const fixId = str(body?.id);
  if (!fixId) return badRequest("Pick a request");
  const fix = await store.getFixRequest(fixId);
  // Someone else's, or one already withdrawn: there's nothing of yours to withdraw.
  if (!fix || fix.email.toLowerCase() !== session.email.toLowerCase() || fix.status === "withdrawn") return NextResponse.json({ error: "Request not found" }, { status: 404 });
  if (fix.status !== "pending") return NextResponse.json({ error: "An admin already decided this" }, { status: 409 });
  const done = await store.decideFixRequest(fix.id, "pending", { status: "withdrawn", note: "", decidedBy: null, decidedAt: new Date().toISOString() });
  if (!done) return NextResponse.json({ error: "An admin already decided this" }, { status: 409 });
  return NextResponse.json(await daysView(session.email, fix.date.slice(0, 7)));
}
