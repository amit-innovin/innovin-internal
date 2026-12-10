import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { snackTimes } from "@/lib/snack-times";
import { extendCutoff, HHMM, SNACK_ORDER_EXTEND_KEY, SNACK_ORDER_KEY, validTimes } from "@/lib/snacks-rules";
import { store } from "@/lib/store";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";

// Admin › Snacks & tea: the two tea rounds, when their answers close, and when the snack order goes in.
export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await snackTimes());
}

export async function PATCH(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const times = { amAt: str(body?.amAt), amClose: str(body?.amClose), pmAt: str(body?.pmAt), pmClose: str(body?.pmClose), orderAt: str(body?.orderAt) };
  if (!validTimes(times)) return badRequest("Use HH:MM times, with each round's answers closing before the round");
  await Promise.all([store.setSetting("snackTea", times), store.setSetting(SNACK_ORDER_EXTEND_KEY, null)]);
  return NextResponse.json(times);
}

// Extend today's snack order cutoff without changing the daily default: { minutes } or { orderAt }.
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const today = todayIST();
  const placed = await store.getSetting<{ date: string }>(SNACK_ORDER_KEY);
  if (placed?.date === today) return NextResponse.json({ error: "Today's snack order is already marked placed" }, { status: 409 });

  const current = await snackTimes();
  let nextOrderAt: string;
  if (typeof body?.minutes === "number" && Number.isFinite(body.minutes) && body.minutes > 0 && body.minutes <= 360) {
    nextOrderAt = extendCutoff(current.orderAt, new Date(), body.minutes);
  } else {
    const raw = str(body?.orderAt);
    if (!HHMM.test(raw)) return badRequest("Choose a valid HH:MM time or number of minutes to extend");
    nextOrderAt = raw;
  }
  await store.setSetting(SNACK_ORDER_EXTEND_KEY, { date: today, orderAt: nextOrderAt });
  return NextResponse.json({ ...current, orderAt: nextOrderAt });
}
