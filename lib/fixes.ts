// Fixing a past day: the rules for asking (pure) and the one admin write behind both
// "Fix a day" and "Approve fix". Server-only: the write reads and changes the store.
import { closedMap, dayMode } from "./days";
import { isWorkingDay } from "./leave";
import { addDays } from "./office-days";
import { id, store } from "./store";
import { todayIST } from "./time";
import type { DayMode, FixReason } from "./types";
import { approvedZohoLeaveOn, pendingZohoLeaveOn, zohoLeave } from "./zoho-people";
import { zohoYearHolidays } from "./zoho-sync";

export const FIX_REASONS: Record<FixReason, string> = { forgot: "Forgot to mark", "wrong-place": "Marked the wrong place", "phone-off": "Phone was off", other: "Other" };
export const FIX_WINDOW_DAYS = 31;

// null when fine, else the message shown to the person.
export function fixProblem(i: { date: string; today: string; to: DayMode; recorded: DayMode | null }): string | null {
  if (i.date === i.today) return "Change today with Change";
  if (i.date > i.today) return "You can't fix a day that hasn't happened yet";
  if (i.date < addDays(i.today, -FIX_WINDOW_DAYS)) return "That day is too long ago to fix here. Ask an admin.";
  if (i.to === i.recorded) return "That's already what's recorded";
  return null;
}

export type FixResult = { ok: true } | { ok: false; status: 404 | 409; code?: string; error: string };

// An admin sets anyone's day (null clears it), any day before today. No location check; every
// change is logged with the admin's email.
export async function applyDayFix(i: { email: string; date: string; mode: DayMode | null; by: string }): Promise<FixResult> {
  const { email, date, mode } = i;
  if (date > todayIST()) return { ok: false, status: 409, error: "You can't mark a day that hasn't happened yet" };
  if (!(await store.getEmployee(email))) return { ok: false, status: 404, error: "Person not found" };
  if (mode === "office") {
    const [closed, away, zoho, zohoHolidays] = await Promise.all([
      closedMap(date, date),
      store.listAwayByEmail(email, 200),
      zohoLeave(email, Number(date.slice(0, 4))),
      zohoYearHolidays(Number(date.slice(0, 4))),
    ]);
    if (closed.has(date)) return { ok: false, status: 409, code: "closed", error: "The office is closed that day" };
    if (!isWorkingDay(date, closed, zohoHolidays)) return { ok: false, status: 409, code: "non-working", error: "That's a non-working day" };
    const appLeave = away.some((a) => a.type === "leave" && (a.status === "approved" || a.status === "pending") && date >= a.startDate && date <= a.endDate);
    if (approvedZohoLeaveOn(zoho.data?.approved, date) || pendingZohoLeaveOn(zoho.data?.pending, date) || appLeave) {
      return { ok: false, status: 409, code: "leave", error: "That day is leave from Zoho People. It can only change there." };
    }
  }
  const now = new Date().toISOString();
  const before = dayMode(await store.getAttendance(email, date));
  if (mode === null) await store.clearDay(email, date);
  else await store.markDay({ id: id(), email, date, checkInAt: now, checkOutAt: null, checkedOut: false, lat: null, lng: null, accuracyM: null, declaredMode: mode, source: "admin" });
  if (before !== mode) await store.addAttendanceChange({ id: id(), email, date, from: before, to: mode, by: i.by, kind: "admin", at: now });
  return { ok: true };
}

// The last 7 working days before today, newest first, with what is recorded.
export async function fixableDays(email: string): Promise<{ date: string; recorded: DayMode | null }[]> {
  const today = todayIST();
  const from = addDays(today, -21);
  const to = addDays(today, -1);
  const years = [...new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))])];
  const [closed, rows, ...holidayMaps] = await Promise.all([closedMap(from, to), store.listAttendanceRange(email, from, to), ...years.map((y) => zohoYearHolidays(y))]);
  const holidays = Object.assign({}, ...holidayMaps) as Record<string, string>;
  const out: { date: string; recorded: DayMode | null }[] = [];
  for (let d = to; d >= from && out.length < 7; d = addDays(d, -1)) {
    if (isWorkingDay(d, closed, holidays)) out.push({ date: d, recorded: dayMode(rows.find((r) => r.date === d)) });
  }
  return out;
}
