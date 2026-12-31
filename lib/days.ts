// What Home and Days show about office days, and the one write behind "I'm in the office".
// Server-only: reads the store. The rules themselves are pure and live in lib/office-days.ts.
import { HI_PER_DAY } from "./hi";
import { officeCheck, officeLocation } from "./geo";
import { type Closed, holidaysFor, isWorkingDay, nonWorkingReason } from "./leave";
import { countOfficeDays, fixableFrom, monthBounds, officeDaysSummary, officeDayTarget, weekdayIndex } from "./office-days";
import { sentLabel } from "./hi";
import { picOf } from "./pictures";
import { isPlanned, plannedOn } from "./plan";
import { attendanceLocation, isCheckedOut } from "./presence";
import { id, store } from "./store";
import { type DroppedOrders, dropOpenOrders } from "./today-orders";
import { todayIST } from "./time";
import { approvedZohoLeaveOn, pendingZohoLeaveOn, zohoLeave } from "./zoho-people";
import { syncEmployeeJoinedOn, zohoYearHolidays } from "./zoho-sync";
import type { AttendanceRow, DayMode } from "./types";

// Rows from the old check-in flow have no declared mode; their position still classifies them.
export function dayMode(row: AttendanceRow | null | undefined): DayMode | null {
  if (!row) return null;
  const mode = attendanceLocation(row);
  return mode === "office" || mode === "remote" ? mode : null;
}

const firstName = (name: string, email: string) => (name.trim() || email.split("@")[0]).split(/\s+/)[0];

// Admin-set closures between two dates, as date → reason.
export async function closedMap(from: string, to: string): Promise<Closed> {
  return new Map((await store.listClosedDays(from, to)).map((r) => [r.date, r.reason]));
}

export async function daysView(email: string, month: string) {
  const today = todayIST();
  const { first, last } = monthBounds(month);
  const closed = await closedMap(first < today ? first : today, last > today ? last : today);
  const monthYear = Number(month.slice(0, 4));
  const todayYear = Number(today.slice(0, 4));
  const [me, rows, leave, todayRows, employees, overrides, todayOverride, zoho, todayZoho, zHolidays, todayZHolidays, fixes, changes] = await Promise.all([
    store.getEmployee(email),
    store.listAttendanceRange(email, first, last),
    store.listAwayByEmail(email, 200),
    store.listAttendance(today),
    store.listEmployees(),
    store.listPlanOverrides(email, first, last),
    store.listPlanOverrides(email, today, today),
    zohoLeave(email, monthYear),
    zohoLeave(email, todayYear),
    zohoYearHolidays(monthYear),
    todayYear === monthYear ? Promise.resolve<Record<string, string>>({}) : zohoYearHolidays(todayYear),
    store.listFixRequests({ email }),
    store.listAttendanceChanges(email, 400),
  ]);
  const effTodayHolidays = todayYear === monthYear ? zHolidays : todayZHolidays;
  const officeDays = me?.officeDays ?? [];
  const holidays = holidaysFor(monthYear, zHolidays);
  const from = fixableFrom(today);
  const { joinedOn } = await syncEmployeeJoinedOn(me, zoho.data?.employee);

  const fixOn = (date: string) => {
    const f = fixes.find((x) => x.date === date && x.status !== "withdrawn");
    return f ? { id: f.id, to: f.to, reason: f.reason, status: f.status, note: f.note, at: f.decidedAt ?? f.createdAt } : null;
  };
  const localLeaveOn = (date: string) => leave.find((row) => row.type === "leave" && (row.status === "pending" || row.status === "approved") && date >= row.startDate && date <= row.endDate);
  const leaveStatus = (date: string, result: typeof zoho) =>
    approvedZohoLeaveOn(result.data?.approved, date)
      ? ("approved" as const)
      : pendingZohoLeaveOn(result.data?.pending, date)
        ? ("pending" as const)
        : localLeaveOn(date)?.status ?? null;

  const days = Array.from({ length: Number(last.slice(8)) }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    const row = rows.find((r) => r.date === date);
    const leave = leaveStatus(date, zoho);
    const working = isWorkingDay(date, closed, zHolidays);
    const override = overrides.find((o) => o.date === date)?.planned;
    const planned = isPlanned({ date, today, officeDays, override, working, leave: !!leave });
    return {
      date,
      mode: dayMode(row),
      checkInAt: row?.checkInAt ?? null,
      checkedOut: isCheckedOut(row),
      source: row?.source ?? null,
      // Added after the day itself, by the person or an admin.
      late: row?.source === "late" || row?.source === "admin",
      working,
      off: closed.has(date) ? null : holidays[date] ?? nonWorkingReason(date, closed, zHolidays),
      // The reason, when an admin closed the office that day.
      closed: closed.get(date) ?? null,
      planned,
      // Planned on top of the usual weekdays.
      added: planned && !officeDays.includes(weekdayIndex(date)),
      leave,
      fixable: date < today && date >= from,
      // Your latest request to fix this day (pending, or how an admin decided it; withdrawn ones drop out).
      fix: fixOn(date),
      // When an admin last changed this day, for "Fixed by an admin on 21 Nov".
      fixedAt: changes.find((c) => c.date === date && c.kind === "admin")?.at ?? null,
    };
  });

  const target = officeDayTarget({ joinedOn, officeExempt: me?.officeExempt ?? false }, month, zHolidays);
  const done = countOfficeDays(days.map((d) => ({ date: d.date, declaredMode: d.mode })));
  const mine = todayRows.find((r) => r.email === email);
  const byEmail = new Map(employees.map((e) => [e.email, e]));
  const inOffice = todayRows.filter((r) => dayMode(r) === "office");
  // Names of others in (never you). Emails and Say hi flags only go to someone who can wave:
  // opted in and checked in at the office themselves.
  const inToday = inOffice.filter((r) => r.email !== email).map((r) => ({ name: firstName(byEmail.get(r.email)?.name ?? "", r.email), pic: picOf(byEmail.get(r.email), r.email) }));
  const canWave = !!me?.sayHi && dayMode(todayRows.find((r) => r.email === email)) === "office";
  // Say hi: who's in (and whether they take waves), and what you've sent today.
  const sentToday = me?.sayHi ? await store.listHiFrom(today, email) : [];

  const myMode = mine ? dayMode(mine) : null;
  const todayLeave = leaveStatus(today, todayZoho);
  // Changing today from office to remote is a choice: being near the office mustn't undo it, on any device.
  const choseRemote = myMode === "remote" && changes.some((c) => c.date === today && c.kind === "self" && c.to === "remote");
  return {
    today,
    month,
    fixableFrom: from,
    // Days before you joined aren't yours to have been present on.
    joinedOn: joinedOn ?? null,
    officeDays,
    office: officeLocation(),
    canAutoCheckInToday: isWorkingDay(today, closed, effTodayHolidays) && !closed.has(today) && !todayLeave && !choseRemote,
    summary: officeDaysSummary({ done, target, month, today, closed, holidays: zHolidays }),
    me: mine && myMode ? { mode: myMode, source: mine.source ?? null, at: mine.checkInAt, ...(mine.officeAt ? { officeAt: mine.officeAt } : {}), checkedOut: isCheckedOut(mine) } : null,
    // Your usual days plus single dates planned in or out ahead of time.
    sayHi: !!me?.sayHi,
    sent: Object.fromEntries(sentToday.map((h) => [h.to, sentLabel(h)])),
    // How many more you can send today (waves and invites share the daily cap).
    hiLeft: Math.max(0, HI_PER_DAY - sentToday.length),
    isOfficeDayToday: plannedOn({ date: today, officeDays, override: todayOverride[0]?.planned, working: isWorkingDay(today, closed, effTodayHolidays), leave: !!todayLeave }),
    days,
    around: {
      // First names, never a headcount (welfare: no "N in today" pressure).
      inToday: { names: inToday, people: canWave ? inOffice.filter((r) => r.email !== email).map((r) => ({ email: r.email, name: firstName(byEmail.get(r.email)?.name ?? "", r.email), pic: picOf(byEmail.get(r.email), r.email), sayHi: !!byEmail.get(r.email)?.sayHi })) : [] },
    },
  };
}
export type DaysView = Awaited<ReturnType<typeof daysView>>;

export type MarkResult =
  | { ok: true; dropped?: DroppedOrders }
  | { ok: false; status: 403 | 409 | 422 | 428; code: "locked" | "future" | "closed" | "outside" | "location-needed" | "not-checked-in" | "already-checked-out"; error: string; distanceM?: number };

// Orders to mention only when something was actually taken off.
export async function leftOffice(email: string): Promise<{ dropped?: DroppedOrders }> {
  const dropped = await dropOpenOrders(email);
  return dropped.tea || dropped.snack ? { dropped } : {};
}

// One tap, today only: office is verified by location (the position is checked, never stored); remote records work-from-home;
// out checks out an active check-in. Past days are fixed by an admin.
export async function markDay(input: { email: string; date: string; mode: DayMode | "out" | null; lat: number | null; lng: number | null; accuracyM: number | null }): Promise<MarkResult> {
  const today = todayIST();
  if (input.date > today) return { ok: false, status: 409, code: "future", error: "You can't mark a day that hasn't happened yet" };
  const now = new Date().toISOString();
  // Nobody is in the office on a closed day, today or when fixing a past day.
  if (input.mode === "office" && (await closedMap(input.date, input.date)).has(input.date)) return { ok: false, status: 409, code: "closed", error: "The office is closed that day" };

  if (input.date === today) {
    if (input.mode === null) {
      await store.clearDay(input.email, today);
      return { ok: true, ...(await leftOffice(input.email)) };
    }
    if (input.mode === "out") {
      const existing = await store.getAttendance(input.email, today);
      if (!existing) return { ok: false, status: 409, code: "not-checked-in", error: "Check in first before checking out" };
      if (isCheckedOut(existing)) return { ok: false, status: 409, code: "already-checked-out", error: "You have already checked out today" };
      await store.checkOut(input.email, today, null);
      return { ok: true };
    }
    let source: AttendanceRow["source"] = "self";
    let checkInAt = now;
    let officeAt: string | null = null;
    const existing = await store.getAttendance(input.email, today);
    if (input.mode === "office") {
      const check = officeCheck({ lat: input.lat, lng: input.lng });
      if (!check.ok) {
        return check.code === "outside"
          ? { ok: false, status: 422, code: "outside", distanceM: check.distanceM, error: "You don't look like you're at the office" }
          : { ok: false, status: 428, code: "location-needed", error: "Share your location once so we can check you're at the office" };
      }
      source = check.source;
      // Preserve morning remote start time when the member later arrives at the office.
      if (existing && dayMode(existing) === "remote" && !isCheckedOut(existing)) {
        checkInAt = existing.checkInAt;
        officeAt = now;
      }
    }
    await store.markDay({ id: id(), email: input.email, date: today, checkInAt, checkOutAt: null, checkedOut: false, officeAt, lat: null, lng: null, accuracyM: null, declaredMode: input.mode, source });
    if (input.mode === "office") {
      // In by themselves after all: an ask to be marked in today has nothing left to do.
      const asked = (await store.listFixRequests({ email: input.email })).find((f) => f.date === today && f.status === "pending");
      if (asked) await store.decideFixRequest(asked.id, "pending", { status: "withdrawn", note: "", decidedBy: null, decidedAt: now });
      return { ok: true };
    }
    if (dayMode(existing) === "office") await store.addAttendanceChange({ id: id(), email: input.email, date: today, from: "office", to: "remote", by: input.email, kind: "self", at: now });
    return { ok: true, ...(await leftOffice(input.email)) };
  }

  // Members mark today only. Past days are fixed by an admin (owner ruling), with the change logged.
  return { ok: false, status: 403, code: "locked", error: "Ask an admin to fix a past day" };
}
