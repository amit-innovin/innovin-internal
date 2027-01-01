import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { ampm } from "@/lib/office";
import { snackSchedule } from "@/lib/snack-times";
import { extendCutoff, extendFloor, HHMM, istClock, SNACK_ORDER_EXTEND_KEY, SNACK_ORDER_KEY, validTimes, type SnackTimes } from "@/lib/snacks-rules";
import { store } from "@/lib/store";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
async function adminActor() {
  const actor = await currentActor();
  return actor?.role === "admin" ? actor : null;
}
const TIME_LABEL: Record<keyof SnackTimes, string> = { amAt: "the morning tea round time", amClose: "when morning answers close", pmAt: "the afternoon tea round time", pmClose: "when afternoon answers close", orderAt: "the snack order time" };

// Admin › Office › Tea & snack times: the saved times (what the steppers edit), today's times (an
// extension moves today's order), and how far today's order was pushed back.
async function view() {
  const { saved, times, extendedBy } = await snackSchedule();
  return { saved, today: times, extendedBy };
}

export async function GET() {
  if (!(await adminActor())) return unauthorized();
  return NextResponse.json(await view());
}

// Saves the five times. Today's order extension stays (it stops counting once the new time is later).
// A round that already happened today can't be moved in the admin page (it says "change it
// tomorrow"); the route itself takes any valid set of times.
export async function PATCH(req: NextRequest) {
  const actor = await adminActor();
  if (!actor) return unauthorized();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const times = { amAt: str(body?.amAt), amClose: str(body?.amClose), pmAt: str(body?.pmAt), pmClose: str(body?.pmClose), orderAt: str(body?.orderAt) };
  if (!validTimes(times)) return badRequest("Use HH:MM times, with each round's answers closing before the round");
  const { saved: before } = await snackSchedule();
  await store.setSetting("snackTea", times);
  // One row per time that moved.
  for (const k of Object.keys(TIME_LABEL) as (keyof SnackTimes)[]) {
    if (before[k] !== times[k]) await recordAudit(actor.email, { kind: "office", what: `changed ${TIME_LABEL[k]}`, from: ampm(before[k]), to: ampm(times[k]), note: "Applied right away", link: "/admin/office?tab=tea" });
  }
  return NextResponse.json(await view());
}

// Today's snack order only, never the daily time: { minutes } pushes it back from the later of the
// cut-off and now; { orderAt } sets a time after the usual cut-off and now; { clear: true } goes back to the saved time.
export async function POST(req: NextRequest) {
  const actor = await adminActor();
  if (!actor) return unauthorized();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  const today = todayIST();
  const placed = await store.getSetting<{ date: string }>(SNACK_ORDER_KEY);
  if (placed?.date === today) return NextResponse.json({ error: "Today's snack order is already marked placed" }, { status: 409 });
  const { times: current, saved, extendedBy } = await snackSchedule();
  if (body.clear === true) {
    await store.setSetting(SNACK_ORDER_EXTEND_KEY, null);
    if (extendedBy > 0) await recordAudit(actor.email, { kind: "office", what: "put today’s snack order back to its usual time", from: ampm(current.orderAt), to: ampm(saved.orderAt), note: "Today only", link: "/admin/office?tab=tea" });
    return NextResponse.json(await view());
  }
  const now = new Date();
  let nextOrderAt: string;
  if (typeof body.minutes === "number" && Number.isFinite(body.minutes) && body.minutes > 0 && body.minutes <= 360) {
    nextOrderAt = extendCutoff(current.orderAt, now, body.minutes);
  } else {
    const raw = str(body.orderAt);
    if (!HHMM.test(raw)) return badRequest("Choose a valid HH:MM time or number of minutes to extend");
    // Later than the usual cut-off and now (so Undo can step an extension back down).
    const floor = extendFloor(saved.orderAt, istClock(now), raw);
    if (floor) return NextResponse.json({ error: `Pick a time after ${ampm(floor)}.`, code: "too-early", floor }, { status: 400 });
    nextOrderAt = raw;
  }
  await store.setSetting(SNACK_ORDER_EXTEND_KEY, { date: today, orderAt: nextOrderAt });
  if (nextOrderAt !== current.orderAt) await recordAudit(actor.email, { kind: "office", what: "extended today’s snack order", from: ampm(current.orderAt), to: ampm(nextOrderAt), note: "Today only · members saw the new time at once", link: "/admin/office?tab=tea" });
  return NextResponse.json(await view());
}
