// The admin-set times for tea rounds and the snack order, with the owner's defaults.
import { DEFAULT_SNACK_TIMES, HHMM, SNACK_ORDER_EXTEND_KEY, type SnackTimes, validTimes } from "./snacks-rules";
import { store } from "./store";
import { todayIST } from "./time";

export async function snackTimes(): Promise<SnackTimes> {
  return (await snackSchedule()).times;
}

const min = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

// Today's times (an extended order counts), the saved times the admin edits, and how many minutes
// an admin pushed today's order back (0 when not extended).
export async function snackSchedule(): Promise<{ times: SnackTimes; saved: SnackTimes; extendedBy: number }> {
  const [stored, extend] = await Promise.all([
    store.getSetting<Partial<SnackTimes>>("snackTea"),
    store.getSetting<{ date?: string; orderAt?: string }>(SNACK_ORDER_EXTEND_KEY),
  ]);
  const merged = { ...DEFAULT_SNACK_TIMES, ...(stored ?? {}) };
  const saved = validTimes(merged) ? merged : DEFAULT_SNACK_TIMES;
  if (extend?.date === todayIST() && typeof extend.orderAt === "string" && HHMM.test(extend.orderAt) && extend.orderAt > saved.orderAt) {
    return { times: { ...saved, orderAt: extend.orderAt }, saved, extendedBy: min(extend.orderAt) - min(saved.orderAt) };
  }
  return { times: saved, saved, extendedBy: 0 };
}

// Office-only features (tea, snacks, Say hi, office Wi-Fi reports) need an office check-in today;
// a remote day doesn't count.
export async function inOfficeToday(email: string, today: string) {
  const row = await store.getAttendance(email, today);
  const { dayMode } = await import("./days");
  return dayMode(row) === "office";
}
