import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { feedFor } from "@/lib/feed";

export const dynamic = "force-dynamic";

// The Feed: announcements, events, notes, kudos, polls and this week's celebrations.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const admin = actor.role === "admin";
  const feed = await feedFor(actor.email);
  // Members don't get going counts (a number that changes nothing for them); admins plan with it.
  const posts = admin ? feed.posts : feed.posts.map((p) => (p.type === "event" ? (({ going: _g, ...rest }) => rest)(p) : p));
  return NextResponse.json({ ...feed, posts, canModerate: admin });
}
