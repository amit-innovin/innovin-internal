import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { reviewCounts, reviewQueues } from "@/lib/review";

export const dynamic = "force-dynamic";

// Admin › Review: the leave and attendance-fix queues with their context (read-only).
// ?counts=1 gives only the number of pending fix requests, for the nav badge.
export async function GET(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (req.nextUrl.searchParams.get("counts")) return NextResponse.json(await reviewCounts());
  return NextResponse.json(await reviewQueues());
}
