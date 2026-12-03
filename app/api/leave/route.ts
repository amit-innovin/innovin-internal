import { NextRequest, NextResponse } from "next/server";
import { currentActor, isAdmin, requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { closedMap } from "@/lib/days";
import { leaveOverview, summarize } from "@/lib/leave-data";
import { store } from "@/lib/store";
import { todayIST } from "@/lib/time";
import { zohoLeave } from "@/lib/zoho-people";
import { syncEmployeeJoinedOn, zohoYearHolidays } from "@/lib/zoho-sync";

// The leave tracker. Balances are per person and per leave type, so this needs a verified
// identity — a device cookie isn't enough to know whose entitlement to apply.
export async function GET(req: NextRequest) {
  const today = todayIST();
  const year = Number(today.slice(0, 4));

  if (req.nextUrl.searchParams.get("scope") === "overview") {
    if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ year, ...(await leaveOverview(year, today)) });
  }

  const session = await requestActor(req);
  if (!session) return NextResponse.json({ signedIn: false, year }, { status: 200 });

  const [employee, rows, balances, zoho, closed, zohoHolidays] = await Promise.all([
    store.getEmployee(session.email),
    store.listAwayByEmail(session.email, 2147483647),
    store.listLeaveBalances(year),
    zohoLeave(session.email, year),
    closedMap(`${year}-01-01`, `${year}-12-31`),
    zohoYearHolidays(year),
  ]);
  const { joinedOn } = await syncEmployeeJoinedOn(employee, zoho.data?.employee);
  const person = { name: employee?.name ?? session.name, joinedOn };
  const balance = balances.find((b) => b.email === session.email);
  return NextResponse.json({ signedIn: true, name: person.name, ...summarize(person, rows, year, today, balance, closed, zohoHolidays), zoho, applyUrl: zohoApplyUrl() }, { headers: { "Cache-Control": "private, no-store" } });
}

// Where members apply for leave: Zoho People, where each person's approver decides.
// ZOHO_PEOPLE_LEAVE_URL can point straight at the portal's leave page.
const zohoApplyUrl = () => process.env.ZOHO_PEOPLE_LEAVE_URL || `https://people.zoho.${process.env.ZOHO_DATA_CENTER || "com"}/`;

const TYPES = ["cl", "sl", "el", "fl"] as const;

// Admins record a person's balances as they stand in Zoho People. Stored with the moment they
// were taken, so app-side requests are counted on top rather than double-counted.
export async function PATCH(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  const email = str(body.email).trim().toLowerCase();
  if (!email || !(await store.getEmployee(email))) return NextResponse.json({ error: "Person not found" }, { status: 404 });

  const input = (body.available ?? {}) as Record<string, unknown>;
  const available: Partial<Record<(typeof TYPES)[number], number>> = {};
  for (const type of TYPES) {
    if (input[type] === undefined || input[type] === null || input[type] === "") continue;
    const days = Number(input[type]);
    // Half-day granularity, and nobody has a thousand days owing.
    if (!Number.isFinite(days) || days < 0 || days > 365 || Math.round(days * 2) !== days * 2) {
      return badRequest(`Enter ${type.toUpperCase()} as a number of days, in halves`);
    }
    available[type] = days;
  }

  const allRequests = await store.listAwayByEmail(email, 2147483647);
  const requestedIds = body.reconciledRequestIds ?? [];
  if (!Array.isArray(requestedIds) || requestedIds.some(id => typeof id !== "string" || !allRequests.some(r => r.id === id && r.type === "leave" && r.status === "approved" && r.leaveType && available[r.leaveType as keyof typeof available] !== undefined))) return badRequest("Select approved requests reflected in the copied balance");
  const actor = await currentActor();
  const row = await store.setLeaveBalance({
    email,
    year: Number(todayIST().slice(0, 4)),
    available,
    reconciledRequestIds: [...new Set(requestedIds)] as string[],
    asOf: new Date().toISOString(),
    updatedBy: actor ? actor.name || actor.email : null,
  });
  return NextResponse.json({ ok: true, asOf: row.asOf });
}
