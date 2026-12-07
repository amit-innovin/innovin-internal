import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { STEP_GOAL } from "@/lib/steps";
import { resolveStepDate } from "@/lib/steps-rules";
import { id, store } from "@/lib/store";
import { stepsBoard } from "@/lib/today";
import { todayIST } from "@/lib/time";

const intVal = (v: unknown) => {
  if (typeof v === "number") return Number.isInteger(v) ? v : NaN;
  if (typeof v === "string" && /^\d+$/.test(v.trim())) return Number(v.trim());
  return NaN;
};

// The 10K challenge contains employee identities and activity, so reads and writes
// both require the same verified identity as the directory.
export async function GET(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  return NextResponse.json(await stepsBoard(session));
}

// Log today or backfill any day in the last 7 days. `steps` is optional: when present it
// decides `hit` on its own (≥ goal = hit).
export async function POST(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in to log your steps" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();

  const date = resolveStepDate(body.date, todayIST());
  if (!date) return badRequest("Pick a day in the last 7 days");

  // { add: n, date? } adds to that day's total (the phone's step counter, a bit at a time).
  if (body.add !== undefined) {
    const add = intVal(body.add);
    if (!Number.isInteger(add) || add < 1 || add > 50_000) return badRequest("Add between 1 and 50,000 steps");
    const { steps, hit } = await store.addSteps(session.email, date, add);
    return NextResponse.json({ ok: true, date, hit, steps });
  }
  const steps = body.steps === null || body.steps === undefined || body.steps === "" ? null : intVal(body.steps);
  if (steps !== null && (!Number.isInteger(steps) || steps < 0 || steps > 200_000)) {
    return badRequest("Steps should be a whole number");
  }
  // An explicit count settles it; without one, the toggle is the answer.
  const hit = steps !== null ? steps >= STEP_GOAL : body.hit === true;

  const row = await store.setSteps({
    id: id(),
    email: session.email,
    date,
    hit,
    steps,
    createdAt: new Date().toISOString(),
  });
  return NextResponse.json({ ok: true, date, hit: row.hit, steps: row.steps });
}
