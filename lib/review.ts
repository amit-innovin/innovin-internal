// Admin › Review one by one (board: AdminReview). The leave and attendance-fix queues with the
// context the board shows. Claims, Speak up, reported posts and feedback come from their own
// admin routes; every decision goes through the existing write routes.
import { closedMap, dayMode } from "./days";
import { LEAVE_LABELS, needsApproval, type LeaveType } from "./leave";
import { summarize } from "./leave-data";
import { countOfficeDays, monthBounds, officeDayTarget, scheduleLabel } from "./office-days";
import { picOf } from "./pictures";
import { store } from "./store";
import { todayIST } from "./time";
import type { AwayRow, DayMode, EmployeeRow } from "./types";
import { zohoAttendance, zohoTeamSummary } from "./zoho-people";
import { zohoYearHolidays } from "./zoho-sync";

type Pic = NonNullable<ReturnType<typeof picOf>>;

export type ZohoDay = { status: string; matches: boolean } | null;

// Zoho's attendance word for a day, read against what the member asked for. Zoho says "Present"
// (or gives a check-in) for an office day; remote and absent days don't match an office request.
export function zohoMatches(status: string | null, checkIn: string | null, to: DayMode): ZohoDay {
  const word = (status ?? "").trim();
  if (!word && !checkIn) return null;
  const present = /present/i.test(word) || !!checkIn;
  const remote = /remote|wfh|work from home/i.test(word);
  return { status: word || "Checked in", matches: to === "office" ? present && !remote : remote || !present };
}

// Other people away on any of the same days (approved or still waiting), named once each.
export function alsoAway(request: Pick<AwayRow, "id" | "email" | "startDate" | "endDate">, rows: AwayRow[], nameOf: (email: string) => string) {
  const names = new Set<string>();
  for (const r of rows) {
    if (r.id === request.id || r.email === request.email || r.type === "wfh") continue;
    if (r.status !== "approved" && r.status !== "pending") continue;
    if (r.startDate <= request.endDate && r.endDate >= request.startDate) names.add(nameOf(r.email));
  }
  return [...names].sort();
}

export type ReviewFix = {
  id: string; email: string; name: string; pic: Pic | null; date: string;
  from: DayMode | null; to: DayMode; reason: string; createdAt: string; zoho: ZohoDay;
};
export type ReviewLeave = {
  id: string; email: string; name: string; pic: Pic | null; leaveType: LeaveType | null; typeLabel: string;
  startDate: string; endDate: string; days: number; halfDay: boolean; reason: string; createdAt: string;
  balance: { remaining: number; asOf: string | null } | null;
  alsoAway: string[];
  month: { usual: string; done: number; target: number | null };
};
export type ReviewZohoLeave = { id: string; email: string; name: string; pic: Pic | null; type: string; from: string; to: string; days: number };
export type ReviewData = { fixes: ReviewFix[]; leave: ReviewLeave[]; zohoPending: ReviewZohoLeave[] };

// The admin nav's People badge: pending fix requests (cheap: no Zoho calls).
export async function reviewCounts() {
  return { fixes: (await store.listFixRequests({ status: "pending" })).length };
}

export async function reviewQueues(today = todayIST()): Promise<ReviewData> {
  const year = Number(today.slice(0, 4));
  const [employees, fixRows, pending, recent] = await Promise.all([
    store.listEmployees(), store.listFixRequests({ status: "pending" }), store.listPendingAway(), store.listAway(1000),
  ]);
  const byEmail = new Map<string, EmployeeRow>(employees.map((e) => [e.email, e]));
  const nameOf = (email: string) => byEmail.get(email)?.name || email;
  const picFor = (email: string) => picOf(byEmail.get(email) ?? { email }, email);

  // Oldest first: the one waiting longest is decided first.
  const fixes = await Promise.all(
    [...fixRows].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(async (f): Promise<ReviewFix> => {
      const z = await zohoAttendance(f.email, f.date, f.date).catch(() => null);
      const entry = z?.entries.find((e) => e.date === f.date);
      const current = await store.getAttendance(f.email, f.date);
      return {
        id: f.id, email: f.email, name: nameOf(f.email), pic: picFor(f.email), date: f.date,
        from: dayMode(current), to: f.to, reason: f.reason, createdAt: f.createdAt,
        zoho: entry ? zohoMatches(entry.status, entry.checkIn, f.to) : null,
      };
    }),
  );

  const leaveRows = pending.filter(needsApproval).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const month = today.slice(0, 7);
  const { first } = monthBounds(month);
  const [closed, holidays, balances] = leaveRows.length
    ? await Promise.all([closedMap(`${year}-01-01`, `${year}-12-31`), zohoYearHolidays(year).catch(() => ({})), store.listLeaveBalances(year)])
    : [new Map<string, string>(), {}, []];
  const balanceFor = new Map(balances.map((b) => [b.email, b]));
  const leave = await Promise.all(
    leaveRows.map(async (r): Promise<ReviewLeave> => {
      const person = byEmail.get(r.email);
      const [mine, attendance] = await Promise.all([store.listAwayByEmail(r.email, 500), store.listAttendanceRange(r.email, first, today)]);
      let balance: ReviewLeave["balance"] = null;
      if (person && r.leaveType && r.leaveType !== "ml") {
        const summary = summarize(person, mine, year, today, balanceFor.get(r.email), closed, holidays);
        const row = summary.ledger.find((l) => l.type === r.leaveType);
        if (row) balance = { remaining: row.remaining, asOf: summary.asOf };
      }
      return {
        id: r.id, email: r.email, name: nameOf(r.email), pic: picFor(r.email), leaveType: r.leaveType,
        typeLabel: r.leaveType ? LEAVE_LABELS[r.leaveType] : "Leave",
        startDate: r.startDate, endDate: r.endDate, days: r.days, halfDay: r.halfDay, reason: r.reason, createdAt: r.createdAt,
        balance,
        alsoAway: alsoAway(r, recent, nameOf),
        month: {
          usual: scheduleLabel(person?.officeDays ?? []),
          done: countOfficeDays(attendance),
          target: person ? officeDayTarget(person, month, holidays) : null,
        },
      };
    }),
  );

  // Leave still waiting in Zoho People: shown so nothing is missed, decided there.
  const active = employees.filter((e) => !e.leftOn).map((e) => e.email);
  const team = await zohoTeamSummary(active, year).catch(() => new Map());
  const zohoPending: ReviewZohoLeave[] = [];
  for (const [email, entry] of team) {
    const known = employees.find((e) => e.email.toLowerCase() === email.toLowerCase())?.email ?? email;
    for (const p of entry.pending ?? []) {
      zohoPending.push({ id: `zoho-${p.id}`, email: known, name: nameOf(known), pic: picFor(known), type: p.type, from: p.from, to: p.to, days: p.days });
    }
  }
  zohoPending.sort((a, b) => a.from.localeCompare(b.from));
  return { fixes, leave, zohoPending };
}
