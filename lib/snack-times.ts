// The admin-set times for tea rounds and the snack order, with the owner's defaults.
import { DEFAULT_SNACK_TIMES, type SnackTimes, validTimes } from "./snacks-rules";
import { store } from "./store";

export async function snackTimes(): Promise<SnackTimes> {
  const saved = await store.getSetting<Partial<SnackTimes>>("snackTea");
  const merged = { ...DEFAULT_SNACK_TIMES, ...(saved ?? {}) };
  return validTimes(merged) ? merged : DEFAULT_SNACK_TIMES;
}

// Today's tea rounds and snacks are for anyone who has checked in today (office or remote).
export async function checkedInToday(email: string, today: string) {
  const row = await store.getAttendance(email, today);
  const { dayMode } = await import("./days");
  return dayMode(row) !== null;
}

// Physical office features (Say hi waves, office Wi-Fi reports) require an office check-in today.
export async function inOfficeToday(email: string, today: string) {
  const row = await store.getAttendance(email, today);
  const { dayMode } = await import("./days");
  return dayMode(row) === "office";
}
