import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { nextNineIST, validNeedId } from "@/lib/admin-today";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { store } from "@/lib/store";

// Admin Today's "Later": hides one card for the signed-in admin until 9 am IST tomorrow.
// POST { id } snoozes it; DELETE { id } is Undo. Each admin's snoozes are their own.
type Checked = { ok: false; res: Response } | { ok: true; email: string; id: string };
async function admin(req: NextRequest): Promise<Checked> {
  const actor = await currentActor();
  if (actor?.role !== "admin") return { ok: false, res: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return { ok: false, res: limited };
  const body = await readJSON(req);
  const id: unknown = body?.id;
  if (!validNeedId(id)) return { ok: false, res: badRequest("Which card?") };
  return { ok: true, email: actor.email, id };
}

export async function POST(req: NextRequest): Promise<Response> {
  const a = await admin(req);
  if (!a.ok) return a.res;
  const now = Date.now();
  const until = nextNineIST(now);
  await store.setSnooze({ email: a.email, itemId: a.id, until }, new Date(now).toISOString());
  return NextResponse.json({ ok: true, until });
}

export async function DELETE(req: NextRequest): Promise<Response> {
  const a = await admin(req);
  if (!a.ok) return a.res;
  await store.clearSnooze(a.email, a.id);
  return NextResponse.json({ ok: true });
}
