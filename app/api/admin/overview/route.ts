import { NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { needsYou } from "@/lib/admin-queue";
import { adminOverview } from "@/lib/admin-view";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

// Everything the admin Overview, Today and Office days screens show, in one read.
export async function GET() {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = Date.now();
  const asked = store.listSnoozes(actor.email, new Date(now).toISOString());
  const [overview, queue, snoozes] = await Promise.all([adminOverview(), needsYou(actor.email, now, asked), asked]);
  // snoozed: your snoozed card ids, so the page can also hide the cards it builds itself.
  return NextResponse.json({ ...overview, needsYou: queue, snoozed: snoozes.map((z) => z.itemId) });
}
