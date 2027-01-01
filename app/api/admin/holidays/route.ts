import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { clientIp } from "@/lib/http";
import { holidaysFor } from "@/lib/leave";
import { todayIST } from "@/lib/time";
import { zohoHolidays, type ZohoHolidaysResult } from "@/lib/zoho-people";

export const dynamic = "force-dynamic";

// Admin › Office › Closed days: public holidays from today to the end of next year (the company's
// built-in list plus Zoho People's), and how the Zoho sync went. ?refresh=1 is "Sync now".
// Only dates and names; nothing about people.
export async function GET(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const fresh = req.nextUrl.searchParams.get("refresh") === "1";
  if (fresh) {
    const limited = enforce([["writeIp", clientIp(req)]]);
    if (limited) return limited;
  }
  const today = todayIST();
  const year = Number(today.slice(0, 4));
  const results: ZohoHolidaysResult[] = await Promise.all([zohoHolidays(year, { fresh }), zohoHolidays(year + 1, { fresh })]);
  const merged = { ...holidaysFor(year, results[0].holidays), ...holidaysFor(year + 1, results[1].holidays) };
  const holidays = Object.entries(merged).filter(([date]) => date >= today).sort(([a], [b]) => a.localeCompare(b)).map(([date, name]) => ({ date, name }));
  // This year's sync decides the line; next year's list often isn't published yet.
  const { state, fetchedAt } = results[0];
  return NextResponse.json({ state, fetchedAt: fetchedAt ?? null, holidays });
}
