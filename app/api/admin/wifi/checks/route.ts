import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { store } from "@/lib/store";
import { todayIST } from "@/lib/time";
import { istDayStart, patterns } from "@/lib/wifi-checks";
import { adminCheckView } from "@/lib/wifi-view";

// Admin › Wi-Fi: today's checks with who ran them, and Patterns over the last 7 days.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  if (actor.role !== "admin") return NextResponse.json({ error: "Only admins can see this" }, { status: 403 });
  const today = todayIST();
  const weekStart = istDayStart(new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10));
  const [week, reports] = await Promise.all([store.listWifiChecks(weekStart), store.listWifi(500)]);
  const todayStart = istDayStart(today);
  return NextResponse.json({
    today: await adminCheckView(week.filter((c) => c.createdAt >= todayStart)),
    patterns: patterns(week, reports.filter((r) => r.createdAt >= weekStart)),
  });
}
