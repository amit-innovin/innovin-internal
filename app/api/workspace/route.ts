import { NextRequest, NextResponse } from "next/server";
import { markDay } from "@/lib/days";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";
import { todayIST } from "@/lib/time";
import { workspaceData } from "@/lib/workspace";
import { currentActor, requestActor } from "@/lib/admin";
import type { WorkspaceProfile } from "@/lib/types";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export async function GET() {
  const user = await currentActor();
  if (!user) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  return NextResponse.json(await workspaceData(user));
}

export async function PATCH(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  const patch: Partial<Omit<WorkspaceProfile, "email">> = {};
  for (const field of ["designation", "department", "project", "floor", "desk", "focus"] as const) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "string" || str(body[field]).length > 120) return badRequest("Keep profile fields under 120 characters");
      patch[field] = str(body[field]).trim();
    }
  }
  return NextResponse.json(await store.saveWorkspaceProfile(user.email, patch));
}

export async function POST(req: NextRequest) {
  const user = await requestActor(req);
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const mode = body?.mode;
  if (mode !== "office" && mode !== "remote" && mode !== "out") return badRequest("Choose office or remote");
  const today = todayIST();
  if (mode === "out") {
    await store.checkOut(user.email, today, new Date().toISOString());
    return NextResponse.json({ ok: true });
  }
  const lat = num(body?.lat), lng = num(body?.lng), accuracyM = num(body?.accuracyM);
  if ((lat === null) !== (lng === null) || (lat !== null && (Math.abs(lat) > 90 || Math.abs(lng!) > 180)) || (accuracyM !== null && accuracyM < 0)) {
    return badRequest("Invalid coordinates");
  }
  const result = await markDay({ email: user.email, date: today, mode, lat, lng, accuracyM });
  if (!result.ok) return NextResponse.json({ error: result.error, code: result.code, distanceM: result.distanceM }, { status: result.status });
  return NextResponse.json({ ok: true });
}
