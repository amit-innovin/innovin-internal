// The admin-set times for tea rounds and the snack order, with the owner's defaults.
import { DEFAULT_SNACK_TIMES, HHMM, SNACK_ORDER_EXTEND_KEY, type SnackTimes, validTimes } from "./snacks-rules";
import { store } from "./store";
import { todayIST } from "./time";

// Today's times plus the order cutoff before any admin extension, so the menu can say "Extended +30 min".
export async function snackTimesWithBase(): Promise<SnackTimes & { baseOrderAt: string }> {
  const saved = await store.getSetting<Partial<SnackTimes>>("snackTea");
  const merged = { ...DEFAULT_SNACK_TIMES, ...(saved ?? {}) };
  const base = validTimes(merged) ? merged : DEFAULT_SNACK_TIMES;
  return { ...(await snackTimes()), baseOrderAt: base.orderAt };
}

export async function snackTimes(): Promise<SnackTimes> {
  const [saved, extend] = await Promise.all([
    store.getSetting<Partial<SnackTimes>>("snackTea"),
    store.getSetting<{ date?: string; orderAt?: string }>(SNACK_ORDER_EXTEND_KEY),
  ]);
  const merged = { ...DEFAULT_SNACK_TIMES, ...(saved ?? {}) };
  const base = validTimes(merged) ? merged : DEFAULT_SNACK_TIMES;
  if (extend?.date === todayIST() && typeof extend.orderAt === "string" && HHMM.test(extend.orderAt) && extend.orderAt > base.orderAt) {
    return { ...base, orderAt: extend.orderAt };
  }
  return base;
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
