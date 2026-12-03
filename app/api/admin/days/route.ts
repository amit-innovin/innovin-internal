import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { closedMap, dayMode } from "@/lib/days";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { isWorkingDay } from "@/lib/leave";
import { id, store } from "@/lib/store";
import { todayIST, validDate } from "@/lib/time";
import { approvedZohoLeaveOn, pendingZohoLeaveOn, zohoLeave } from "@/lib/zoho-people";
import { zohoYearHolidays } from "@/lib/zoho-sync";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const istIso = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`).toISOString();

// An admin fixes anyone's day, any day up to today. No location check; every change is
// logged with the admin's email ("Every change you make is logged with your name").
export async function POST(req: NextRequest) {
  const actor = await currentActor();
  if (actor?.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const email = str(body?.email).trim().toLowerCase(), date = str(body?.date);
  const mode = body?.mode === "office" ? "office" : body?.mode === "remote" ? "remote" : body?.mode === "none" ? null : undefined;
  if (!email || !validDate(date) || mode === undefined) return badRequest("Pick a person, a day and in office, remote or not in office");
  const checkInTime = body?.checkInTime === undefined || body?.checkInTime === null || body?.checkInTime === "" ? null : str(body.checkInTime).trim();
  const checkOutTime = body?.checkOutTime === undefined || body?.checkOutTime === null || body?.checkOutTime === "" ? null : str(body.checkOutTime).trim();
  if ((checkInTime && !HHMM.test(checkInTime)) || (checkOutTime && !HHMM.test(checkOutTime))) return badRequest("Enter valid times as HH:MM");
  if (checkInTime && checkOutTime && checkOutTime < checkInTime) return badRequest("Check-out time can't be before check-in time");
  if (date > todayIST()) return NextResponse.json({ error: "You can't mark a day that hasn't happened yet" }, { status: 409 });
  if (!(await store.getEmployee(email))) return NextResponse.json({ error: "Person not found" }, { status: 404 });
  if (mode === "office") {
    const [closed, away, zoho, zohoHolidays] = await Promise.all([
      closedMap(date, date),
      store.listAwayByEmail(email, 200),
      zohoLeave(email, Number(date.slice(0, 4))),
      zohoYearHolidays(Number(date.slice(0, 4))),
    ]);
    if (closed.has(date)) return NextResponse.json({ error: "The office is closed that day", code: "closed" }, { status: 409 });
    if (!isWorkingDay(date, closed, zohoHolidays)) return NextResponse.json({ error: "That's a non-working day", code: "non-working" }, { status: 409 });
    const appLeave = away.some((a) => a.type === "leave" && (a.status === "approved" || a.status === "pending") && date >= a.startDate && date <= a.endDate);
    if (approvedZohoLeaveOn(zoho.data?.approved, date) || pendingZohoLeaveOn(zoho.data?.pending, date) || appLeave) {
      return NextResponse.json({ error: "That day is leave from Zoho People. It can only change there.", code: "leave" }, { status: 409 });
    }
  }
  const now = new Date().toISOString();
  const beforeRow = await store.getAttendance(email, date);
  const before = dayMode(beforeRow);
  const inIso = checkInTime ? istIso(date, checkInTime) : checkOutTime && beforeRow ? beforeRow.checkInAt : now;
  if (mode === null) await store.clearDay(email, date);
  else {
    await store.markDay({ id: id(), email, date, checkInAt: inIso, checkOutAt: null, lat: null, lng: null, accuracyM: null, declaredMode: mode, source: "admin" });
    if (checkOutTime) await store.checkOut(email, date, istIso(date, checkOutTime));
  }
  if (before !== mode || !!checkInTime || !!checkOutTime) await store.addAttendanceChange({ id: id(), email, date, from: before, to: mode, by: actor.email, kind: "admin", at: now });
  return NextResponse.json({ ok: true });
}
