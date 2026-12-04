// Who's around today, for members: in the office, working remotely, or on leave.
// Names only: never a leave type or reason, a check-in time, a headcount, or anyone not yet
// marked (that list is the admins'). You aren't listed, and nor is anyone who has left.
// Leave shows only once it's approved (in Zoho or here), so a pending request stays private.
import { attendanceLocation } from "./presence";
import type { AttendanceRow, AwayRow, EmployeeRow } from "./types";
import { approvedZohoLeaveOn, type ZohoLeaveRecord } from "./zoho-people";

export type Around = { remote: string[]; leave: string[] };

// First names, with a last initial when two people share one.
export function shortNames(names: string[]): string[] {
  const split = names.map((n) => n.trim().split(/\s+/));
  const count = new Map<string, number>();
  for (const [first] of split) count.set(first, (count.get(first) ?? 0) + 1);
  return split.map(([first, ...rest]) => (count.get(first)! > 1 && rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first));
}

export function groupAround(input: {
  viewer: string;
  today: string;
  employees: EmployeeRow[];
  attendance: AttendanceRow[];
  away: AwayRow[];
  zoho: Map<string, ZohoLeaveRecord[]>;
}): Around {
  const viewer = input.viewer.toLowerCase();
  const people = input.employees
    .filter((e) => !e.leftOn && e.email.toLowerCase() !== viewer)
    .map((e) => ({ email: e.email, name: e.name?.trim() || e.email.split("@")[0] }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const remote: string[] = [];
  const leave: string[] = [];
  for (const p of people) {
    const row = input.attendance.find((r) => r.email.toLowerCase() === p.email.toLowerCase() && r.date === input.today);
    const mode = row ? attendanceLocation(row) : null;
    if (mode === "office") continue; // Home's "In office" list already has them.
    if (mode === "remote") remote.push(p.name);
    else if (
      approvedZohoLeaveOn(input.zoho.get(p.email), input.today) ||
      input.away.some((a) => a.email.toLowerCase() === p.email.toLowerCase() && a.type === "leave" && a.status === "approved" && input.today >= a.startDate && input.today <= a.endDate)
    ) leave.push(p.name);
  }
  return { remote: shortNames(remote), leave: shortNames(leave) };
}

// Members' People directory: everyone still here (you included), with their team, today's
// status and usual office days. The same limits as above: no counts, leave types, times or
// pending requests. Someone who hasn't marked today simply has no status.
export type Today = "office" | "remote" | "leave" | null;
export type DirectoryPerson = { email: string; name: string; team: string | null; today: Today; officeDays: number[]; me: boolean };

export function todayOf(email: string, input: { today: string; attendance: AttendanceRow[]; away: AwayRow[]; zoho: Map<string, ZohoLeaveRecord[]> }): Today {
  const key = email.toLowerCase();
  const row = input.attendance.find((r) => r.email.toLowerCase() === key && r.date === input.today);
  const mode = row ? attendanceLocation(row) : null;
  if (mode === "office" || mode === "remote") return mode;
  const leave = approvedZohoLeaveOn(input.zoho.get(email), input.today) ||
    input.away.some((a) => a.email.toLowerCase() === key && a.type === "leave" && a.status === "approved" && input.today >= a.startDate && input.today <= a.endDate);
  return leave ? "leave" : null;
}

export function directory(input: {
  viewer: string;
  today: string;
  employees: EmployeeRow[];
  attendance: AttendanceRow[];
  away: AwayRow[];
  zoho: Map<string, ZohoLeaveRecord[]>;
  teams: Map<string, string | null>;
}): DirectoryPerson[] {
  const viewer = input.viewer.toLowerCase();
  return input.employees
    .filter((e) => !e.leftOn)
    .map((e) => ({
      email: e.email,
      name: e.name?.trim() || e.email.split("@")[0],
      team: input.teams.get(e.email.toLowerCase()) ?? null,
      today: todayOf(e.email, input),
      officeDays: e.officeExempt ? [] : [...(e.officeDays ?? [])].sort((a, b) => a - b),
      me: e.email.toLowerCase() === viewer,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
