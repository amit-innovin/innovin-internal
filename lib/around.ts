// Who's around today, for members: in the office, working remotely, or on leave.
// Names only: never a leave type or reason, a check-in time, a headcount, or anyone not yet
// marked (that list is the admins'). You aren't listed, and nor is anyone who has left.
// Leave shows only once it's approved (in Zoho or here), so a pending request stays private.
import type { Pic } from "./picture-choices";
import { picOf } from "./pictures";
import { attendanceLocation } from "./presence";
import type { AttendanceRow, AwayRow, EmployeeRow } from "./types";
import { approvedZohoLeaveOn, type ZohoLeaveRecord } from "./zoho-people";

// A name and picture only: never an email.
export type NamedPic = { name: string; pic: Pic | null };
export type Around = { remote: NamedPic[]; leave: NamedPic[] };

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
    .map((e) => ({ email: e.email, name: e.name?.trim() || e.email.split("@")[0], pic: picOf(e) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const remote: typeof people = [];
  const leave: typeof people = [];
  for (const p of people) {
    const row = input.attendance.find((r) => r.email.toLowerCase() === p.email.toLowerCase() && r.date === input.today);
    const mode = row ? attendanceLocation(row) : null;
    if (mode === "office") continue; // Home's "In office" list already has them.
    if (mode === "remote") remote.push(p);
    else if (
      approvedZohoLeaveOn(input.zoho.get(p.email), input.today) ||
      input.away.some((a) => a.email.toLowerCase() === p.email.toLowerCase() && a.type === "leave" && a.status === "approved" && input.today >= a.startDate && input.today <= a.endDate)
    ) leave.push(p);
  }
  const named = (list: typeof people): NamedPic[] => { const short = shortNames(list.map((p) => p.name)); return list.map((p, i) => ({ name: short[i], pic: p.pic })); };
  return { remote: named(remote), leave: named(leave) };
}

// Members' People directory: everyone still here (you included), with their team, today's
// status and usual office days. The same limits as above: no counts, leave types, times or
// pending requests. Someone who hasn't marked today simply has no status.
export type Today = "office" | "remote" | "leave" | null;
// The profile adds a birthday (day and month only, "MM-DD"; null when hidden or unknown), whole years
// at Innovin (never the date) and, only for a viewer who can say hi (opted in and in the office
// today), whether each person takes waves.
export type DirectoryPerson = {
  email: string; name: string; pic: Pic | null; team: string | null; today: Today; officeDays: number[]; me: boolean;
  birthday: string | null; birthdayHidden: boolean; years: number | null; sayHi?: boolean;
};

// Whole years since joining, on `today` (both ISO dates).
export function yearsSince(joinedOn: string | null | undefined, today: string): number | null {
  if (!joinedOn || !/^\d{4}-\d{2}-\d{2}$/.test(joinedOn) || joinedOn > today) return null;
  const years = Number(today.slice(0, 4)) - Number(joinedOn.slice(0, 4));
  return today.slice(5) >= joinedOn.slice(5) ? years : years - 1;
}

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
  people: Map<string, { team: string | null; birthday: string | null }>;
}): DirectoryPerson[] {
  const viewer = input.viewer.toLowerCase();
  const me = input.employees.find((e) => e.email.toLowerCase() === viewer);
  const canSayHi = !!me?.sayHi && todayOf(viewer, input) === "office";
  return input.employees
    .filter((e) => !e.leftOn)
    .map((e) => {
      const key = e.email.toLowerCase();
      const z = input.people.get(key);
      // Zoho's birthday first, an admin-entered one as the fallback (as the Feed does).
      const day = z?.birthday ?? e.birthday ?? null;
      const known = !!day && /^\d{2}-\d{2}$/.test(day);
      return {
        email: e.email,
        name: e.name?.trim() || e.email.split("@")[0],
        pic: picOf(e),
        team: z?.team ?? null,
        today: todayOf(e.email, input),
        officeDays: e.officeExempt ? [] : [...(e.officeDays ?? [])].sort((a, b) => a - b),
        me: key === viewer,
        birthday: known && !e.hideBirthday ? day : null,
        birthdayHidden: !!e.hideBirthday,
        years: yearsSince(e.joinedOn, input.today),
        ...(canSayHi && key !== viewer ? { sayHi: !!e.sayHi } : {}),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
