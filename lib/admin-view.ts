// What the admin area shows: today across the office & remote, leave balances/requests,
// and full attendance + employee details (all gated behind isAdmin()).
import { closedMap, dayMode } from "./days";
import { holidaysFor, isWorkingDay, nonWorkingReason } from "./leave";
import { summarize } from "./leave-data";
import { countOfficeDays, monthBounds, officeDayTarget, scheduleLabel } from "./office-days";
import { isPlanned } from "./plan";
import { isCheckedOut } from "./presence";
import { snackTimes } from "./snack-times";
import { currentRound } from "./snacks-rules";
import { STEP_GOAL, stepStreak } from "./steps";
import { store } from "./store";
import { todayIST } from "./time";
import { approvedZohoLeaveOn, pendingZohoLeaveOn, zohoAttendance, zohoLeave, zohoTeamLeave, type ZohoLeaveRecord } from "./zoho-people";
import { syncEmployeeJoinedOn, syncEmployeesWithZoho, zohoYearHolidays } from "./zoho-sync";
import type { AttendanceRow, AttendanceSource, AwayRow, DayMode, EmployeeRow } from "./types";
import type { Pic } from "./picture-choices";
import { picOf } from "./pictures";

// Anyone not marked in office or remote and not on leave reads as null ("not in office").
export type TodayState = "office" | "remote" | "leave" | null;
export type PersonRow = {
  email: string; name: string; pic: Pic | null; role: "admin" | "member"; schedule: string; officeDays: number[]; exempt: boolean;
  joinedOn: string | null; lastSeenAt: string;
  today: TodayState; markedAt: string | null; checkedOut: boolean; checkinNudged: boolean; source: AttendanceSource | null;
  leaveType: string | null; leaveStatus: "approved" | "pending" | null;
  monthOfficeDays: number; monthRemoteDays: number; monthTarget: number | null; pendingLeaveCount: number;
  stepsOffset: number; stepsTotalDays: number; stepsStreak: number; stepsToday: number | null; stepsHit: boolean;
  stepsLeague: boolean; sayHi: boolean;
  birthday: string | null; hideBirthday: boolean;
  left: boolean; leftOn: string | null;
};

const onLeave = (away: AwayRow[], email: string, date: string) =>
  away.find((a) => a.email === email && a.type === "leave" && (a.status === "approved" || a.status === "pending") && date >= a.startDate && date <= a.endDate) ?? null;

function personRow(
  e: EmployeeRow,
  todayRow: AttendanceRow | undefined,
  monthRows: AttendanceRow[],
  away: AwayRow[],
  stepsRows: { date: string; hit: boolean; steps: number | null }[],
  today: string,
  month: string,
  zoho?: ZohoLeaveRecord[],
  zohoHolidays: Record<string, string> = {},
  checkinNudged = false,
): PersonRow {
  const leave = onLeave(away, e.email, today);
  const approved = approvedZohoLeaveOn(zoho, today);
  const mode = dayMode(todayRow);
  const hitDates = stepsRows.filter((s) => s.hit).map((s) => s.date);
  const todayStep = stepsRows.find((s) => s.date === today);
  return {
    email: e.email,
    name: e.name || e.email.split("@")[0],
    pic: picOf(e),
    role: e.role,
    exempt: e.officeExempt ?? false,
    schedule: e.officeExempt ? "Fully remote" : scheduleLabel(e.officeDays ?? []),
    officeDays: e.officeDays ?? [],
    joinedOn: e.joinedOn ?? null,
    lastSeenAt: e.lastSeenAt || e.createdAt,
    today: mode ?? (approved || leave ? "leave" : null),
    markedAt: mode ? todayRow?.checkInAt ?? null : null,
    checkedOut: mode ? isCheckedOut(todayRow) : false,
    checkinNudged: !mode && !approved && !leave && checkinNudged,
    source: mode ? todayRow?.source ?? null : null,
    leaveType: approved?.type ?? leave?.leaveType ?? null,
    leaveStatus: approved ? "approved" : leave ? (leave.status as "approved" | "pending") : null,
    monthOfficeDays: countOfficeDays(monthRows.map((r) => ({ date: r.date, declaredMode: dayMode(r) }))),
    monthRemoteDays: new Set(monthRows.filter((r) => dayMode(r) === "remote").map((r) => r.date)).size,
    monthTarget: officeDayTarget({ joinedOn: e.joinedOn ?? null, officeExempt: e.officeExempt ?? false }, month, zohoHolidays),
    pendingLeaveCount: away.filter((a) => a.email === e.email && a.type === "leave" && a.status === "pending").length,
    stepsOffset: e.stepsOffset ?? 0,
    stepsTotalDays: (e.stepsOffset ?? 0) + hitDates.length,
    stepsStreak: stepStreak(hitDates, today),
    stepsToday: todayStep?.steps ?? (todayStep?.hit ? STEP_GOAL : null),
    stepsHit: todayStep?.hit ?? false,
    stepsLeague: e.stepsLeague ?? false,
    sayHi: e.sayHi ?? false,
    birthday: e.birthday ?? null,
    hideBirthday: e.hideBirthday ?? false,
    left: !!e.leftOn,
    leftOn: e.leftOn ?? null,
  };
}

export async function adminOverview() {
  const today = todayIST();
  const month = today.slice(0, 7);
  const { first, last } = monthBounds(month);
  const [rawEmployees, todayRows, away, tea, steps, checkinNudges] = await Promise.all([
    store.listEmployees(), store.listAttendance(today), store.listAway(500), store.listTeaAnswers(today), store.listSteps(), store.listCheckinNudges(today),
  ]);
  const [monthAttendance, times, zoho, zohoHolidays, { employees }] = await Promise.all([
    Promise.all(rawEmployees.map((e) => store.listAttendanceRange(e.email, first, last))),
    snackTimes(),
    zohoTeamLeave(rawEmployees.filter((e) => !e.leftOn).map((e) => e.email), Number(today.slice(0, 4))),
    zohoYearHolidays(Number(today.slice(0, 4))),
    syncEmployeesWithZoho(rawEmployees),
  ]);
  // Why today isn't a working day, or null. Nobody is reminded to check in, or to order snacks, then.
  const dayOff = nonWorkingReason(today, await closedMap(today, today), zohoHolidays);
  const round = currentRound(new Date(), times) ?? { id: "pm" as const, at: times.pmAt, closesAt: times.pmClose, open: false, next: null };
  const teaGoing = tea.filter((t) => t.round === round.id && t.going);
  const stepsByEmail = new Map<string, { date: string; hit: boolean; steps: number | null }[]>();
  for (const s of steps) stepsByEmail.set(s.email, [...(stepsByEmail.get(s.email) ?? []), s]);
  const nudgedToday = new Set(checkinNudges.map((n) => n.email));

  const people = employees
    .map((e, i) => personRow(e, todayRows.find((r) => r.email === e.email), monthAttendance[i], away, stepsByEmail.get(e.email) ?? [], today, month, zoho.get(e.email), zohoHolidays, nudgedToday.has(e.email)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const active = people.filter((p) => !p.left);
  const counts = {
    active: active.length,
    office: active.filter((p) => p.today === "office").length,
    remote: active.filter((p) => p.today === "remote").length,
    leave: active.filter((p) => p.today === "leave").length,
    notMarked: active.filter((p) => p.today === null).length,
    checkedOut: active.filter((p) => p.checkedOut).length,
    pendingLeaves: active.reduce((sum, p) => sum + p.pendingLeaveCount, 0),
  };
  const names = new Map(employees.map((e) => [e.email, (e.name || e.email).split(" ")[0]]));
  return {
    today, month, dayOff, total: active.length, counts,
    tea: { round: round.id, at: round.at, closesAt: round.closesAt, count: teaGoing.length, names: teaGoing.map((t) => names.get(t.email) ?? t.email.split("@")[0]) },
    people,
  };
}
export type AdminOverview = Awaited<ReturnType<typeof adminOverview>>;

const stripAway = ({ submitterRef: _r, ...rest }: AwayRow) => rest;

// One person's full view for the admin detail panel: attendance timestamps & calendar, changes,
// leave ledger + Zoho snapshot + requests, steps, schedule, and access settings.
export async function personMonth(email: string, month: string) {
  const today = todayIST();
  const year = Number(month.slice(0, 4));
  const { first, last } = monthBounds(month);
  const [emp, closed, yearClosed, rows, away, changes, overrides, stepsRows, balances, zoho, zohoHolidays, zohoAtt, fixRows] = await Promise.all([
    store.getEmployee(email),
    closedMap(first, last),
    closedMap(`${year}-01-01`, `${year}-12-31`),
    store.listAttendanceRange(email, first, last),
    store.listAwayByEmail(email, 2147483647),
    store.listAttendanceChanges(email, 20),
    store.listPlanOverrides(email, first, last),
    store.listSteps(),
    store.listLeaveBalances(year),
    zohoLeave(email, year),
    zohoYearHolidays(year),
    zohoAttendance(email, first, today < last ? today : last),
    store.listFixRequests({ email }),
  ]);
  const officeDays = emp?.officeDays ?? [];
  const holidays = holidaysFor(year, zohoHolidays);
  const { joinedOn, profile: zohoProfile } = await syncEmployeeJoinedOn(emp, zoho.data?.employee);
  const zohoAttByDate = new Map(zohoAtt.entries.map((entry) => [entry.date, { date: entry.date, status: entry.status, checkIn: entry.checkIn }]));
  const days = Array.from({ length: Number(last.slice(8)) }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    const att = rows.find((r) => r.date === date);
    const attMode = dayMode(att);
    const zApproved = approvedZohoLeaveOn(zoho.data?.approved, date);
    const zPending = pendingZohoLeaveOn(zoho.data?.pending, date);
    const aRow = onLeave(away, email, date);
    const mode = attMode ?? (zApproved || zPending || aRow ? ("leave" as const) : null);
    const working = isWorkingDay(date, closed, zohoHolidays);
    const override = overrides.find((o) => o.date === date)?.planned;
    const planned = isPlanned({ date, today, officeDays, override, working, leave: !!(zApproved || zPending || aRow) });
    return {
      date,
      working,
      closedReason: closed.get(date) ?? null,
      holiday: holidays[date] ?? null,
      mode,
      planned,
      checkInAt: att?.checkInAt ?? null,
      checkedOut: isCheckedOut(att),
      source: att?.source ?? null,
      zohoPunch: zohoAttByDate.get(date) ?? null,
      leaveType: zApproved?.type ?? zPending?.type ?? aRow?.leaveType ?? null,
      leaveStatus: zApproved ? ("approved" as const) : zPending ? ("pending" as const) : aRow ? (aRow.status as "approved" | "pending") : null,
      leaveHalfDay: aRow?.halfDay ?? false,
    };
  });

  const officeCount = countOfficeDays(rows.map((r) => ({ date: r.date, declaredMode: dayMode(r) })));
  const remoteCount = new Set(rows.filter((r) => dayMode(r) === "remote").map((r) => r.date)).size;
  const leaveCount = days.filter((d) => d.mode === "leave" && d.date <= today).length;
  const plannedCount = days.filter((d) => d.date > today && d.planned && !d.leaveStatus).length;
  const target = emp ? officeDayTarget({ joinedOn, officeExempt: emp.officeExempt ?? false }, month, zohoHolidays) : null;

  const balance = balances.find((b) => b.email === email);
  const leaveSummary = summarize({ name: emp?.name ?? email, joinedOn }, away, year, today, balance, yearClosed, zohoHolidays);

  const mySteps = stepsRows.filter((s) => s.email === email).sort((a, b) => b.date.localeCompare(a.date));
  const hitDates = mySteps.filter((s) => s.hit).map((s) => s.date);
  const todayStep = mySteps.find((s) => s.date === today);

  return {
    month,
    employee: emp
      ? {
          email: emp.email, name: emp.name || emp.email.split("@")[0], picture: emp.picture, role: emp.role,
          joinedOn, officeDays: emp.officeDays ?? [], exempt: emp.officeExempt ?? false,
          stepsOffset: emp.stepsOffset ?? 0, stepsLeague: emp.stepsLeague ?? false, sayHi: emp.sayHi ?? false,
          birthday: emp.birthday ?? null, hideBirthday: emp.hideBirthday ?? false,
          left: !!emp.leftOn, leftOn: emp.leftOn ?? null, createdAt: emp.createdAt, lastSeenAt: emp.lastSeenAt,
        }
      : null,
    zohoProfile: zohoProfile ?? null,
    zohoAttendance: zohoAtt.entries.map(({ date, status, checkIn }) => ({ date, status, checkIn })),
    // Their requests to fix a past day, waiting in Admin › Review, and the days an approved one changed.
    fixes: fixRows.filter((f) => f.status === "pending").map(({ id, date, from, to, reason, createdAt }) => ({ id, date, from, to, reason, createdAt })),
    approvedFixes: fixRows.filter((f) => f.status === "approved" && f.date >= first && f.date <= last).map((f) => f.date),
    days,
    summary: { office: officeCount, remote: remoteCount, leave: leaveCount, planned: plannedCount, target },
    changes,
    leave: {
      ...leaveSummary,
      zoho,
      snapshotAvailable: balance?.available ?? {},
      reconciledRequestIds: balance?.reconciledRequestIds ?? [],
      appRequests: [...away].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(stripAway),
      zohoApproved: [...(zoho.data?.approved ?? [])].reverse(),
      zohoPending: [...(zoho.data?.pending ?? [])].reverse(),
    },
    steps: {
      offset: emp?.stepsOffset ?? 0,
      totalDays: (emp?.stepsOffset ?? 0) + hitDates.length,
      streak: stepStreak(hitDates, today),
      todayHit: todayStep?.hit ?? false,
      todaySteps: todayStep?.steps ?? (todayStep?.hit ? STEP_GOAL : null),
      recent: mySteps.slice(0, 14).map((s) => ({ date: s.date, hit: s.hit, steps: s.steps })),
    },
  };
}
export type PersonMonth = Awaited<ReturnType<typeof personMonth>>;

// The People grid: everyone's month, every day of it (closed days carry why), across office, remote
// and leave, plus check-in times (for Undo), each person's pending fix requests, and totals.
export async function teamMonth(month: string, today = todayIST()) {
  const { first, last } = monthBounds(month);
  const year = Number(month.slice(0, 4));
  const [closed, rawEmployees, zohoHolidays, fixRows] = await Promise.all([closedMap(first, last), store.listEmployees(), zohoYearHolidays(year), store.listFixRequests({ status: "pending" })]);
  const { employees } = await syncEmployeesWithZoho(rawEmployees);
  const days: { date: string; closed: string | null; future: boolean }[] = [];
  for (let d = 1; d <= Number(last.slice(8)); d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    days.push({ date, closed: nonWorkingReason(date, closed, zohoHolidays), future: date > today });
  }
  // Each person's own attendance and leave (all of it: a capped "newest N" list would drop old months).
  const [rows, allAway, zoho] = await Promise.all([
    Promise.all(employees.map((e) => store.listAttendanceRange(e.email, first, last))),
    store.listAway(2147483647),
    zohoTeamLeave(employees.filter((e) => !e.leftOn).map((e) => e.email), year),
  ]);
  const awayByEmail = new Map<string, AwayRow[]>();
  for (const a of allAway) {
    const list = awayByEmail.get(a.email);
    if (list) list.push(a);
    else awayByEmail.set(a.email, [a]);
  }
  const people = employees.map((e, i) => {
    const marks: Record<string, "office" | "remote" | "leave"> = {};
    const times: Record<string, { checkInAt: string; checkedOut: boolean; source: AttendanceSource | null }> = {};
    const fixes: Record<string, { id: string; from: DayMode | null; to: DayMode; reason: string; createdAt: string }> = {};
    for (const f of fixRows) if (f.email === e.email && f.date >= first && f.date <= last) fixes[f.date] = { id: f.id, from: f.from, to: f.to, reason: f.reason, createdAt: f.createdAt };
    const empAway = awayByEmail.get(e.email) ?? [];
    let office = 0, remote = 0, leave = 0;
    for (const { date, closed: shut, future } of days) {
      if (shut || future) continue;
      const att = rows[i].find((r) => r.date === date);
      const mode = dayMode(att);
      if (mode) {
        marks[date] = mode;
        if (att) times[date] = { checkInAt: att.checkInAt, checkedOut: isCheckedOut(att), source: att.source ?? null };
        if (mode === "office") office++;
        else remote++;
      } else if (approvedZohoLeaveOn(zoho.get(e.email), date) || onLeave(empAway, e.email, date)) {
        marks[date] = "leave";
        leave++;
      }
    }
    const target = officeDayTarget({ joinedOn: e.joinedOn ?? null, officeExempt: e.officeExempt ?? false }, month, zohoHolidays);
    return { email: e.email, name: e.name || e.email.split("@")[0], pic: picOf(e), role: e.role, exempt: e.officeExempt ?? false, left: !!e.leftOn, marks, times, fixes, office, remote, leave, target };
  });
  // Every pending fix request, any month: the "N fix requests waiting ›" link opens Review's queue.
  return { month, today, days, people, fixesWaiting: fixRows.length };
}
export type TeamMonth = Awaited<ReturnType<typeof teamMonth>>;
