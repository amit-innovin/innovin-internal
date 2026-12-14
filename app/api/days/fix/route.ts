import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { closedMap, daysView, dayMode } from "@/lib/days";
import { FIX_REASONS, fixableDays, fixProblem } from "@/lib/fixes";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { id, store } from "@/lib/store";
import { todayIST, validDate } from "@/lib/time";
import type { FixReason } from "@/lib/types";

export const dynamic = "force-dynamic";

const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });

// The days the caller can ask an admin to fix, and what is recorded for each.
export async function GET(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return signIn();
  return NextResponse.json({ days: await fixableDays(session.email) });
}

// Asks an admin to fix one past day: { date, to: "office" | "remote", reason }.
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
  // What is recorded comes from the server, never the client.
  const recorded = dayMode(await store.getAttendance(email, date));
  const problem = fixProblem({ date, today: todayIST(), to, recorded });
  if (problem) return badRequest(problem);
  if (to === "office" && (await closedMap(date, date)).has(date)) return badRequest("The office is closed that day");
  const row = await store.addFixRequest({ id: id(), email, date, from: recorded, to, reason: reason as FixReason, status: "pending", note: "", decidedBy: null, decidedAt: null, createdAt: new Date().toISOString() });
  if (!row) return NextResponse.json({ error: "You've already asked to fix this day" }, { status: 409 });
  return NextResponse.json(await daysView(email, todayIST().slice(0, 7)), { status: 201 });
}
