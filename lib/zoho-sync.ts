import { store } from "./store";
import type { EmployeeRow } from "./types";
import { zohoDirectory, zohoHolidays, type ZohoEmployeeProfile } from "./zoho-people";

/** Live company holidays discovered from Zoho People for `year`, empty when disconnected/unavailable. */
export async function zohoYearHolidays(year: number): Promise<Record<string, string>> {
  const result = await zohoHolidays(year);
  return result.holidays;
}

/**
 * Matches a single local employee to their Zoho directory profile by Innovin email and backfills
 * a missing local `joinedOn` date into the store without overwriting manual admin entries.
 */
export async function syncEmployeeJoinedOn(
  employee: Pick<EmployeeRow, "email" | "joinedOn"> | null | undefined,
  preloadedProfile?: ZohoEmployeeProfile,
): Promise<{ joinedOn: string | null; profile?: ZohoEmployeeProfile }> {
  if (!employee) return { joinedOn: null, profile: preloadedProfile };
  let profile = preloadedProfile;
  if (!profile) {
    const dir = await zohoDirectory();
    profile = dir.employees.get(employee.email.toLowerCase());
  }
  if (!employee.joinedOn && profile?.joinedOn) {
    await store.setJoinedOn(employee.email, profile.joinedOn).catch(() => false);
    return { joinedOn: profile.joinedOn, profile };
  }
  return { joinedOn: employee.joinedOn, profile };
}

/**
 * Matches all local employees to Zoho People directory records by email, backfilling missing
 * `joinedOn` dates in the store and returning updated employee objects plus matched profiles.
 */
export async function syncEmployeesWithZoho(employees: EmployeeRow[]): Promise<{
  employees: EmployeeRow[];
  profiles: Map<string, ZohoEmployeeProfile>;
}> {
  const dir = await zohoDirectory();
  if (dir.employees.size === 0) return { employees, profiles: new Map() };
  const profiles = new Map<string, ZohoEmployeeProfile>();
  const backfills: Promise<unknown>[] = [];
  const merged = employees.map((emp) => {
    const profile = dir.employees.get(emp.email.toLowerCase());
    if (!profile) return emp;
    profiles.set(emp.email, profile);
    if (!emp.joinedOn && profile.joinedOn) {
      backfills.push(store.setJoinedOn(emp.email, profile.joinedOn).catch(() => false));
      return { ...emp, joinedOn: profile.joinedOn };
    }
    return emp;
  });
  if (backfills.length) await Promise.all(backfills);
  return { employees: merged, profiles };
}
