// Server-only: reads the store and Zoho (cached) for lib/around.ts.
import { groupAround } from "./around";
import { store } from "./store";
import { todayIST } from "./time";
import { zohoTeamLeave } from "./zoho-people";

export async function whoIsAround(viewer: string) {
  const today = todayIST();
  const [employees, attendance, away] = await Promise.all([store.listEmployees(), store.listAttendance(today), store.listAway(500)]);
  const zoho = await zohoTeamLeave(employees.filter((e) => !e.leftOn).map((e) => e.email), Number(today.slice(0, 4))).catch(() => new Map());
  return { today, ...groupAround({ viewer, today, employees, attendance, away, zoho }) };
}
export type WhoIsAround = Awaited<ReturnType<typeof whoIsAround>>;
