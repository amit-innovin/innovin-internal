import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { store } from "@/lib/store";
import { popsUp } from "@/lib/publish";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";

// The important announcement the caller hasn't acknowledged yet (the oldest one still pinned).
export async function GET(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const today = todayIST();
  const [rows, acked] = await Promise.all([store.listAnnouncements(50), store.listAckedAnnouncementIds(session.email)]);
  const seen = new Set(acked);
  const now = Date.now();
  const next = rows
    // Unacknowledged, and either pinned until today or later, or posted in the last 14 days.
    .filter((a) => !seen.has(a.id) && popsUp(a, today, now))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return NextResponse.json(
    { announcement: next ? { id: next.id, title: next.title, body: next.body, authorName: next.authorName ?? null, edited: !!next.editedAt } : null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
