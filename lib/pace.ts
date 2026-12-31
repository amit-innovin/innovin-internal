// Pure rules behind Home's "This week" card and the office-day verdict (prototype: docs/design/m3/).
// The verdict is information, never a score: green when the plan meets the rule, amber only when
// you need to act, and no red, because this is a mandate.
import type { DaysView } from "./days";
import { addDays, weekdayIndex } from "./office-days";

export type PaceState = "done" | "track" | "short" | "none";
export type Pace = { state: PaceState; short: string; long: string; tone: "success" | "warn" | "neutral" };

const monthName = (month: string) => new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function paceVerdict(input: { done: number; planned: number; target: number | null; month: string }): Pace {
  const { done, planned, target, month } = input;
  if (!target) return { state: "none", short: "No office days needed", long: "No office days needed this month", tone: "neutral" };
  if (done >= target) return { state: "done", short: `Done for ${monthName(month)}`, long: `Done: ${target} of ${target} office days`, tone: "success" };
  const spare = done + planned - target;
  if (spare >= 0) {
    return spare === 0
      ? { state: "track", short: "On track", long: "On track. Every planned day counts", tone: "success" }
      : { state: "track", short: `On track · ${spare} spare`, long: `On track, with ${spare} spare ${spare === 1 ? "day" : "days"}`, tone: "success" };
  }
  return { state: "short", short: `Plan ${-spare} more`, long: `Plan ${-spare} more ${-spare === 1 ? "day" : "days"} to reach ${target}`, tone: "warn" };
}

// Only in the view of today's own month; another month's view never includes today.
const countsToday = (view: DaysView) => {
  const today = view.days.find((d) => d.date === view.today);
  return !!today && view.me === null && view.isOfficeDayToday && !today.leave;
};

// Future days already planned (and not on leave), plus today while it's still open, one of your
// office days, and not a leave day.
export function plannedCount(view: DaysView): number {
  return view.days.filter((d) => d.date > view.today && d.planned && !d.leave).length + (countsToday(view) ? 1 : 0);
}

export type WeekDay = { date: string; label: string; day: number; state: "done" | "remote" | "planned" | "empty" | "leave" | "off"; today: boolean };
const LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

// Monday to Friday of the week that contains today. A week can cross into another month, which
// `view` doesn't hold: `more` is that month's days.
export function weekStrip(view: DaysView, more: DaysView["days"] = []): WeekDay[] {
  const monday = addDays(view.today, -weekdayIndex(view.today));
  return LABELS.map((label, i) => {
    const date = addDays(monday, i);
    const row = view.days.find((d) => d.date === date) ?? more.find((d) => d.date === date);
    const today = date === view.today;
    const state: WeekDay["state"] = row?.mode === "office" ? "done"
      : row?.mode === "remote" ? "remote"
      : row?.leave ? "leave"
      : row && !row.working ? "off"
      : row?.planned || (today && countsToday(view)) ? "planned"
      : "empty";
    return { date, label: today ? "Today" : label, day: Number(date.slice(8)), state, today };
  });
}

// "Present 14 of 22 working days": days marked office or remote, out of the month's working days
// (weekends, holidays, closed days and days before you joined are left out). Approved leave is a
// working day you weren't present; days still ahead, and today until it's marked, are neither.
export function monthPresence(view: Pick<DaysView, "today" | "month" | "days"> & { joinedOn?: string | null }) {
  const n = { office: 0, remote: 0, leave: 0, missing: 0, total: 0 };
  for (const d of view.days) {
    if (!d.working || (view.joinedOn && d.date < view.joinedOn)) continue;
    n.total++;
    if (d.mode) n[d.mode]++;
    else if (d.leave) { if (d.leave === "approved") n.leave++; }
    else if (d.date < view.today) n.missing++;
  }
  return { ...n, present: n.office + n.remote, started: view.month <= view.today.slice(0, 7) };
}

// The other month this week touches, if any ("2027-01" on Thu 31 Dec 2026).
export function weekOtherMonth(today: string): string | null {
  const monday = addDays(today, -weekdayIndex(today));
  return [monday, addDays(monday, 4)].map((d) => d.slice(0, 7)).find((m) => m !== today.slice(0, 7)) ?? null;
}

export type TimeOfDay = "morning" | "afternoon" | "evening";

// Indian time, whatever the device clock's zone is. Late night (before 5:00) still counts as evening.
export function timeOfDayIST(now: Date): TimeOfDay {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(now));
  return hour < 5 ? "evening" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
}
