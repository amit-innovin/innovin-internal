// Fixing a day: the rules for asking (pure) and the one admin write behind both
// "Fix a day" (Admin People) and "Approve fix" (Admin Review). Server-only: the write reads and
// changes the store.
import { closedMap, dayMode, leftOffice } from "./days";
import { isWorkingDay } from "./leave";
import { fixableFrom } from "./office-days";
import { id, store } from "./store";
import { todayIST } from "./time";
import type { DayMode, FixReason } from "./types";
import { approvedZohoLeaveOn, pendingZohoLeaveOn, zohoLeave } from "./zoho-people";
import { zohoYearHolidays } from "./zoho-sync";

export const FIX_REASONS: Record<FixReason, string> = { forgot: "Forgot to mark", "wrong-place": "Marked the wrong place", "phone-off": "Phone was off", location: "Location didn't work", other: "Other" };
export const FIX_NOTE_MAX = 200;

// null when fine, else the message shown to the person.
export function fixProblem(i: { date: string; today: string; to: DayMode; recorded: DayMode | null }): string | null {
  // Today is yours to mark, except "In the office" when your phone can't show where you are.
  if (i.date === i.today && i.to !== "office") return "Mark today instead";
  if (i.date > i.today) return "You can't fix a day that hasn't happened yet";
  if (i.date < fixableFrom(i.today)) return "That day is too long ago to fix here. Ask an admin.";
  if (i.to === i.recorded) return "That's already what's recorded";
  return null;
}

export type FixResult = { ok: true } | { ok: false; status: 404 | 409; code?: string; error: string };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const validCheckInTime = (t: string) => HHMM.test(t);
const istIso = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`).toISOString();

// An admin sets anyone's day (null clears it), any day up to today. No location check; every
// change is logged with the admin's email. An office day can't land on a closed day, a
// non-working day or leave.
export async function applyDayFix(i: { email: string; date: string; mode: DayMode | null; by: string; checkInTime?: string | null }): Promise<FixResult> {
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
  const inIso = i.checkInTime ? istIso(date, i.checkInTime) : now;
  if (mode === null) await store.clearDay(email, date);
  else await store.markDay({ id: id(), email, date, checkInAt: inIso, checkOutAt: null, checkedOut: false, lat: null, lng: null, accuracyM: null, declaredMode: mode, source: "admin" });
  if (mode !== "office" && date === todayIST()) await leftOffice(email);
  if (before !== mode || !!i.checkInTime) await store.addAttendanceChange({ id: id(), email, date, from: before, to: mode, by: i.by, kind: "admin", at: now });
  return { ok: true };
}
