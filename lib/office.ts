// Admin › Office (board: AdminOffice): pure rules for the closed-days calendar, the time steppers
// and the timeline. No Node or React imports.
import { DEFAULT_SNACK_TIMES, type SnackTimes } from "./snacks-rules";

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const toHM = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** "11:00 am", "3:30 pm": the board's clock. */
export const ampm = (hhmm: string) => {
  const n = toMin(hhmm), h = Math.floor(n / 60), m = n % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

/** One stepper tap: ±15 minutes, kept between 6 am and 10 pm. */
export const shiftTime = (hhmm: string, by: number) => toHM(Math.max(6 * 60, Math.min(22 * 60, toMin(hhmm) + by)));

/** Where a time sits on the 9 am–7 pm timeline, in percent. */
export const timelineX = (hhmm: string) => Math.max(0, Math.min(100, ((toMin(hhmm) - 540) / 600) * 100));

/** "2h 28m" / "45m" until a time, from a clock time; null once it's passed. */
export function untilText(hhmm: string, clock: string) {
  const left = toMin(hhmm) - toMin(clock);
  if (left <= 0) return null;
  return left >= 60 ? `${Math.floor(left / 60)}h ${left % 60}m` : `${left}m`;
}

export const isDefaultTimes = (t: SnackTimes) => (Object.keys(DEFAULT_SNACK_TIMES) as (keyof SnackTimes)[]).every((k) => t[k] === DEFAULT_SNACK_TIMES[k]);

/** The times' problems, as the board words them (empty when they can be saved). */
export function timesErrors(t: SnackTimes) {
  const amBad = t.amClose >= t.amAt, pmBad = t.pmClose >= t.pmAt, amPmBad = t.amAt > t.pmClose;
  return {
    bad: { amAt: amPmBad, amClose: amBad, pmAt: false, pmClose: pmBad || amPmBad, orderAt: false } as Record<keyof SnackTimes, boolean>,
    messages: [amBad || pmBad ? "Answers must close before the round." : "", amPmBad ? "Morning tea must be before afternoon answers close." : ""].filter(Boolean),
  };
}

export type MonthCell = { date: string; day: number; weekend: boolean; past: boolean; today: boolean } | null;

/** A Monday-first month grid for YYYY-MM; leading blanks are null. */
export function monthCells(month: string, today: string): MonthCell[] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: MonthCell[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    cells.push({ date, day: d, weekend: wd === 0 || wd === 6, past: date < today, today: date === today });
  }
  return cells;
}

/** The month after (or before) YYYY-MM. */
export function addMonths(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
