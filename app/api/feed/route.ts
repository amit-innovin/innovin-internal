import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { feedFor } from "@/lib/feed";

export const dynamic = "force-dynamic";

// The Feed: announcements, events, notes, kudos, polls and this week's celebrations.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const feed = await feedFor(actor.email);
  // Events carry their going count for everyone (owner decision, 10 Dec: who's going is public).
  return NextResponse.json(feed);
}
