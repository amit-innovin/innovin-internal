import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { shortName } from "@/lib/admin-today";
import type { AuditData } from "@/lib/audit-view";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

const LIMIT = 1000;

// Admin › Audit log: the newest changes since `since` (an ISO instant), with names resolved, and
// the admins for "Done by". Read only: rows are written by the admin routes themselves.
export async function GET(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const raw = req.nextUrl.searchParams.get("since") ?? "";
  const since = Number.isNaN(Date.parse(raw)) ? new Date(Date.now() - 30 * 86_400_000).toISOString() : new Date(raw).toISOString();
  const [rows, people] = await Promise.all([store.listAudit(since, LIMIT), store.listEmployees()]);
  const names = new Map(people.map((p) => [p.email.toLowerCase(), shortName(p.name || p.email.split("@")[0])]));
  const nameOf = (email: string) => names.get(email) ?? shortName(email.split("@")[0]);
  const data: AuditData = {
    rows: rows.map((r) => ({ ...r, byName: nameOf(r.by), aboutName: r.about ? nameOf(r.about) : null })),
    admins: [...new Set(rows.map((r) => r.by))].map((email) => ({ email, name: nameOf(email) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
  return NextResponse.json(data);
}
