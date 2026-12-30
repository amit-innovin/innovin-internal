import { NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { holidaysFor } from "@/lib/leave";
import { todayIST } from "@/lib/time";
import { zohoHolidays } from "@/lib/zoho-people";

export const dynamic = "force-dynamic";

// The holidays Days and leave are counting on, this year and next, and whether they came from Zoho.
// When Zoho sends none, the app falls back to its own short list; admins need to see that.
export async function GET() {
  if ((await currentActor())?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const today = todayIST(), year = Number(today.slice(0, 4));
  const years = await Promise.all([year, year + 1].map(async (y) => {
    const zoho = await zohoHolidays(y);
    const days = Object.entries(holidaysFor(y, zoho.holidays)).filter(([date]) => date >= today).sort(([a], [b]) => a.localeCompare(b)).map(([date, name]) => ({ date, name }));
    return { year: y, fromZoho: Object.keys(zoho.holidays).length > 0, days };
  }));
  return NextResponse.json(years);
}
