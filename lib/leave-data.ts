import {
  canAvailEarned,
  earnedAccrued,
  flexibleEntitlement,
  type HolidayMap,
  holidaysFor,
  leaveLedger,
  leaveCost,
  NO_CLOSED,
  type Closed,
  POLICY_ENTITLEMENT,
  round,
  type LeaveLedger,
  type LeaveType,
} from "./leave";
import { closedMap } from "./days";
import { store } from "./store";
import type { AwayRow, EmployeeRow, LeaveBalanceRow } from "./types";
import { zohoTeamSummary, type ZohoLeaveResult } from "./zoho-people";
import { syncEmployeesWithZoho, zohoYearHolidays } from "./zoho-sync";

// Zoho People is the system of record for leave. This app holds a snapshot an admin copies in
// (lib/types LeaveBalanceRow) with explicitly reconciled app approvals. Local adjustments
// remain estimates, and copied figures are labeled with their freshness.
//
// An earlier version imported a spreadsheet of per-person entitlements. It was dropped because
// it disagreed with Zoho on three of four leave types — including a Casual Leave allowance of 8
// where the signed policy and Zoho both say 4.

export type LeaveSummary = {
  year: number;
  joinedOn: string | null;
  // Where the numbers came from: an admin's Zoho snapshot, or just this app's own requests.
  source: "zoho-snapshot" | "app-only";
  asOf: string | null;
  zoho?: ZohoLeaveResult;
  ledger: LeaveLedger[];
  earned: { accrued: number | null; canAvail: boolean; note: string | null };
  holidays: { date: string; name: string }[];
};

const BALANCE_TYPES = ["cl", "sl", "el", "fl"] as const;

export function entitlementFor(employee: Pick<EmployeeRow, "joinedOn">, year: number) {
  return {
    cl: POLICY_ENTITLEMENT.cl,
    sl: POLICY_ENTITLEMENT.sl,
    el: POLICY_ENTITLEMENT.el,
    fl: flexibleEntitlement(employee.joinedOn, year),
  };
}

export function summarize(
  employee: Pick<EmployeeRow, "name" | "joinedOn">,
  rows: AwayRow[],
  year: number,
  today: string,
  balance?: LeaveBalanceRow,
  closed: Closed = NO_CLOSED,
  extraHolidays: HolidayMap = {},
): LeaveSummary {
  // Only explicitly reconciled approved requests are included in a copied figure.
  // Missing types retain their complete local history. Pending requests are never hidden.
  const requests = rows
    .filter(r => r.type === "leave" && r.leaveType && r.startDate <= `${year}-12-31` && r.endDate >= `${year}-01-01`)
    .filter(r => !(balance?.available[r.leaveType as typeof BALANCE_TYPES[number]] !== undefined && balance?.reconciledRequestIds?.includes(r.id) && r.status === "approved"))
    // A day the office closed after the request was filed costs nothing, so the cost is worked
    // out again whenever a closed date falls inside the request.
    .map(r => {
      const inYear = r.startDate.startsWith(String(year)) && r.endDate.startsWith(String(year));
      const closedInside = [...closed.keys()].some(d => d >= r.startDate && d <= r.endDate);
      const hasExtraHol = Object.keys(extraHolidays).length > 0;
      const days = inYear && !closedInside && !hasExtraHol ? r.days : leaveCost(r.startDate < `${year}-01-01` ? `${year}-01-01` : r.startDate, r.endDate > `${year}-12-31` ? `${year}-12-31` : r.endDate, r.halfDay, closed, extraHolidays);
      return { type: r.leaveType as LeaveType, days, status: r.status };
    });

  const entitlement = entitlementFor(employee, year);
  const ledger = leaveLedger({ entitlement, requests }).map((row) => {
    const snapshot = balance?.available[row.type as (typeof BALANCE_TYPES)[number]];
    if (snapshot === undefined) return row;
    // Treat the snapshot as the truth and take this app's approvals off it. Earned Leave can
    // exceed the annual grant through carry-forward, so entitled tracks the snapshot upward.
    const remaining = round(snapshot - row.used);
    return { ...row, entitled: Math.max(row.entitled, round(snapshot + row.used)), remaining };
  });

  const joinedOn = employee.joinedOn;
  const earned = joinedOn
    ? {
        accrued: earnedAccrued(joinedOn, today),
        canAvail: canAvailEarned(joinedOn, today),
        note: canAvailEarned(joinedOn, today) ? null : "Earned Leave can be availed after one year of service.",
      }
    : { accrued: null, canAvail: false, note: "Ask an admin to add your joining date to track Earned Leave." };

  return {
    year,
    joinedOn,
    source: balance ? "zoho-snapshot" : "app-only",
    asOf: balance?.asOf ?? null,
    ledger,
    earned,
    holidays: Object.entries(holidaysFor(year, extraHolidays))
      .map(([date, name]) => ({ date, name }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

// Everyone's balances for the admin overview.
export async function leaveOverview(year: number, today: string) {
  const closed = await closedMap(`${year}-01-01`, `${year}-12-31`);
  const rawEmployees = await store.listEmployees();
  const activeEmails = rawEmployees.filter((e) => !e.leftOn).map((e) => e.email);
  const [away, balances, zHolidays, { employees, profiles }, zTeam] = await Promise.all([
    Promise.all(rawEmployees.map(e => store.listAwayByEmail(e.email, 2147483647))).then(rows => rows.flat()),
    store.listLeaveBalances(year),
    zohoYearHolidays(year),
    syncEmployeesWithZoho(rawEmployees),
    zohoTeamSummary(activeEmails, year),
  ]);
  const byEmail = new Map<string, AwayRow[]>();
  for (const row of away) byEmail.set(row.email, [...(byEmail.get(row.email) ?? []), row]);
  const balanceFor = new Map(balances.map((b) => [b.email, b]));
  const fetchedAt = new Date().toISOString();

  return {
    people: employees.map((e) => {
      const summary = summarize(e, byEmail.get(e.email) ?? [], year, today, balanceFor.get(e.email), closed, zHolidays);
      const zEntry = zTeam.get(e.email.toLowerCase());
      const profile = profiles.get(e.email) ?? zEntry?.employee;
      if (zEntry) {
        summary.zoho = {
          state: "ready",
          message: "Read from Zoho People.",
          data: {
            fetchedAt,
            balances: zEntry.balances,
            ...(zEntry.extraBalances.length ? { extraBalances: zEntry.extraBalances } : {}),
            approved: zEntry.approved,
            ...(zEntry.pending.length ? { pending: zEntry.pending } : {}),
            ...(profile ? { employee: profile } : {}),
          },
        };
      }
      return {
        name: e.name || e.email,
        email: e.email,
        joinedOn: e.joinedOn,
        stepsOffset: e.stepsOffset,
        zohoProfile: profile ?? null,
        snapshotAvailable: balanceFor.get(e.email)?.available ?? {},
        reconciledRequestIds: balanceFor.get(e.email)?.reconciledRequestIds ?? [],
        approvedRequests: (byEmail.get(e.email) ?? []).filter(r => r.type === "leave" && r.status === "approved" && r.startDate <= `${year}-12-31` && r.endDate >= `${year}-01-01`).map(({ id, startDate, endDate, leaveType, days }) => ({ id, startDate, endDate, leaveType, days })),
        summary,
      };
    }),
  };
}
