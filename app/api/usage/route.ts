import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { enforce } from "@/lib/guard";
import { badRequest, readJSON } from "@/lib/http";
import { id, store } from "@/lib/store";
import { MAX_BATCH, RETENTION_DAYS, cleanEvent, shouldPrune } from "@/lib/usage";
import { usageActor } from "@/lib/usage-actor";
import type { UsageEventRow } from "@/lib/types";

let lastPrunedAt = 0;

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return new NextResponse(null, { status: 204 });
  const actor = usageActor(user.email);
  const limited = enforce([["usageUser", actor]]);
  if (limited) return limited;

  const body = await readJSON(req, 64_000);
  if (!body || !Array.isArray(body.events) || body.events.length > MAX_BATCH) return badRequest();

  const now = Date.now();
  const at = new Date(now).toISOString();
  const rows: UsageEventRow[] = [];
  for (const raw of body.events) {
    const e = cleanEvent(raw);
    if (e) rows.push({ id: id(), at, actor, name: e.name, route: e.route, props: e.props });
  }
  if (rows.length) await store.addUsageEvents(rows);

  if (shouldPrune(now, lastPrunedAt)) {
    lastPrunedAt = now;
    try {
      await store.pruneUsageEvents(new Date(now - RETENTION_DAYS * 86_400_000).toISOString());
    } catch (err) {
      console.error("usage prune failed", err);
    }
  }
  return new NextResponse(null, { status: 204 });
}
