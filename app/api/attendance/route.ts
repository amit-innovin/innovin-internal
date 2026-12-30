import { attendanceLocation, isCheckedOut } from "@/lib/presence";
import { cookies } from "next/headers";
import { pushSession, USER_COOKIE } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { isAllowedEmail } from "@/lib/config";
import { EMAIL_COOKIE, longLivedCookie } from "@/lib/cookies";
import { closedMap } from "@/lib/days";
import { locationTag } from "@/lib/geo";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { holidaysFor, isWorkingDay, nonWorkingReason, workingDaysInMonth } from "@/lib/leave";
import { id, store } from "@/lib/store";
import { attendanceStatus } from "@/lib/today";
import { todayIST } from "@/lib/time";
import { zohoYearHolidays } from "@/lib/zoho-sync";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

// Employee-only: the verified caller's own status (no headcount).
export async function GET(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const email = session.email;
  const date = todayIST();

  // Calendar: one month of the verified caller's own days.
  const month = req.nextUrl.searchParams.get("month");
  if (month !== null) {
    if (!MONTH.test(month)) return badRequest("Invalid month");
    return NextResponse.json(await monthView(month, email, !!session, date));
  }
  return NextResponse.json(await attendanceStatus(email, clientIp(req)));
}

// A day in the calendar: what was worked, and why it was off if nothing was.
async function monthView(month: string, email: string | null, verified: boolean, today: string) {
  const [year, mon] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(lastDay).padStart(2, "0")}`;

  const todayYear = Number(today.slice(0, 4));
  // Leave is only trustworthy for a verified identity — an unsigned device could type any email.
  const [rows, leave, closed, zohoHolidays, todayZHolidays] = await Promise.all([
    email ? store.listAttendanceRange(email, from, to) : Promise.resolve([]),
    verified && email ? store.listAwayByEmail(email, 200) : Promise.resolve([]),
    closedMap(from, to),
    zohoYearHolidays(year),
    todayYear === year ? Promise.resolve<Record<string, string>>({}) : zohoYearHolidays(todayYear),
  ]);

  const holidays = holidaysFor(year, zohoHolidays);
  const upcomingMap = holidaysFor(todayYear, todayYear === year ? zohoHolidays : todayZHolidays);
  const days = Array.from({ length: lastDay }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    const day = rows.find((r) => r.date === date);
    const away = leave.find((r) => (r.status === "pending" || r.status === "approved") && date >= r.startDate && date <= r.endDate);
    return {
      date,
      // Raw coordinates never leave the server — only the office/remote classification.
      present: !!day,
      open: !!day && !isCheckedOut(day),
      location: day ? attendanceLocation(day) : null,
      checkInAt: day?.checkInAt ?? null,
      checkedOut: isCheckedOut(day),
      holiday: holidays[date] ?? null,
      working: isWorkingDay(date, closed, zohoHolidays),
      off: nonWorkingReason(date, closed, zohoHolidays),
      leave: away ? { type: away.leaveType, kind: away.type, status: away.status, halfDay: away.halfDay } : null,
    };
  });

  return {
    month,
    today,
    email,
    verified,
    workingDays: workingDaysInMonth(year, mon, closed, zohoHolidays),
    days,
    // Relative to today, not the month being browsed — these stay useful while paging back.
    upcomingHolidays: Object.entries(upcomingMap)
      .filter(([d]) => d >= today)
      .map(([date, name]) => ({ date, name }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function POST(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  // The signed session is the only source of identity; ignore client-supplied emails.
  const email = session.email;
  const action = body.action;

  if (!EMAIL.test(email)) return badRequest("Enter a valid email");
  if (!isAllowedEmail(email)) {
    return NextResponse.json({ error: "Use your Innovin email" }, { status: 403 });
  }
  if (action !== "in" && action !== "out") return badRequest("Invalid attendance action");

  // Optional browser geolocation — present on check-in when the employee shared it.
  const lat = num(body.lat), lng = num(body.lng), accuracyM = num(body.accuracyM);
  if ((lat === null) !== (lng === null)) return badRequest("Invalid coordinates");
  if (lat != null && (Math.abs(lat) > 90 || Math.abs(lng!) > 180 || (accuracyM != null && accuracyM < 0))) {
    return badRequest("Invalid coordinates");
  }
  const date = todayIST();
  const now = new Date().toISOString();
  const day = await store.getAttendance(email, date);

  let row;
  if (action === "out") {
    if (!day || isCheckedOut(day)) return NextResponse.json({ error: "Check in first" }, { status: 404 });
    row = await store.checkOut(email, date, null);
  } else {
    // Idempotent while checked in; after checkout the same day-row reopens.
    // Only the office/remote answer is kept, never the position it came from.
    const tag = locationTag(lat, lng);
    row = day && !isCheckedOut(day) ? day : await store.checkIn({ id: id(), email, date, checkInAt: now, checkOutAt: null, checkedOut: false, lat: null, lng: null, accuracyM: null, declaredMode: tag === "unknown" ? null : tag });
  }

  const res = NextResponse.json(row);
  res.cookies.set(EMAIL_COOKIE, email, longLivedCookie);
  return res;
}

// "Not you?" — forget the remembered email on this device. Also ends a Google sign-in so a
// shared device can't keep marking attendance as the signed-in person.
export async function DELETE() {
  const binding = pushSession((await cookies()).get(USER_COOKIE)?.value);
  if (binding) await store.revokePushSession(binding.sessionRef).catch(() => console.warn("[push] Session revocation failed; local identity still cleared"));
  const res = NextResponse.json({ ok: true });
  res.cookies.set(EMAIL_COOKIE, "", { expires: new Date(0), path: "/" });
  res.cookies.delete(USER_COOKIE);
  return res;
}
