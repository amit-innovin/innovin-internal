// The admin-set times for tea rounds and the snack order, with the owner's defaults.
import { DEFAULT_SNACK_TIMES, HHMM, SNACK_ORDER_EXTEND_KEY, type SnackTimes, validTimes } from "./snacks-rules";
import { store } from "./store";
import { todayIST } from "./time";

export async function snackTimes(): Promise<SnackTimes> {
  return (await snackSchedule()).times;
}

// Today's times plus how many minutes an admin pushed today's order back (0 when not extended).
export async function snackSchedule(): Promise<{ times: SnackTimes; extendedBy: number }> {
  const [saved, extend] = await Promise.all([
    store.getSetting<Partial<SnackTimes>>("snackTea"),
    store.getSetting<{ date?: string; orderAt?: string }>(SNACK_ORDER_EXTEND_KEY),
  ]);
  const merged = { ...DEFAULT_SNACK_TIMES, ...(saved ?? {}) };
  const base = validTimes(merged) ? merged : DEFAULT_SNACK_TIMES;
  if (extend?.date === todayIST() && typeof extend.orderAt === "string" && HHMM.test(extend.orderAt) && extend.orderAt > base.orderAt) {
    const min = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
    return { times: { ...base, orderAt: extend.orderAt }, extendedBy: min(extend.orderAt) - min(base.orderAt) };
  }
  return { times: base, extendedBy: 0 };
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
