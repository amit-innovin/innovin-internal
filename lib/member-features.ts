// Pure rules for the member app's social features: the step league, poll results and
// celebrations. Server routes read the store and pass rows in.
import { STEP_GOAL, stepStreak } from "./steps";
import type { Pic } from "./picture-choices";
import { picOf } from "./pictures";
import type { EmployeeRow, StepsRow } from "./types";
import type { ZohoPerson } from "./zoho-people";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const shift = (iso: string, days: number) => { const d = day(iso); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const firstName = (e: Pick<EmployeeRow, "name" | "email">) => (e.name.trim() || e.email.split("@")[0]).split(/\s+/)[0];

export const weekStart = (today: string) => shift(today, -((day(today).getUTCDay() + 6) % 7));

// A 10K tick without a count still counts as 10,000 steps, so ticking never ranks below zero.
const counted = (r: StepsRow) => r.steps ?? (r.hit ? STEP_GOAL : 0);

export type LeagueRow = { email: string; name: string; pic: Pic | null; steps: number; streak: number; me: boolean };

export function stepLeague(employees: EmployeeRow[], rows: StepsRow[], today: string, viewer: string) {
  const from = weekStart(today);
  // Only people who joined the league are listed (owner ruling: the league is opt-in).
  const byEmail = new Map(employees.filter((e) => e.stepsLeague).map((e) => [e.email, e]));
  const table = (filter: (r: StepsRow) => boolean): LeagueRow[] => {
    const totals = new Map<string, number>();
    for (const r of rows) if (filter(r) && byEmail.has(r.email)) totals.set(r.email, (totals.get(r.email) ?? 0) + counted(r));
    return [...totals]
      .filter(([, n]) => n > 0)
      .map(([email, n]) => ({ email, name: firstName(byEmail.get(email)!), pic: picOf(byEmail.get(email), email), steps: n, streak: stepStreak(rows.filter((r) => r.email === email && r.hit).map((r) => r.date), today), me: email === viewer }))
      .sort((a, b) => b.steps - a.steps || a.name.localeCompare(b.name));
  };
  const week = table((r) => r.date >= from && r.date <= today);
  const todayTable = table((r) => r.date === today);
  const nudgeIn = (list: LeagueRow[]) => {
    const i = list.findIndex((r) => r.me);
    if (i <= 0) return null;
    return { name: list[i - 1].name, steps: list[i - 1].steps - list[i].steps + 1 };
  };
  const mine = rows.find((r) => r.email === viewer && r.date === today);
  return {
    weekFrom: from,
    week,
    today: todayTable,
    nudge: { week: nudgeIn(week), today: nudgeIn(todayTable) },
    me: { todaySteps: mine ? counted(mine) : 0, hit: mine?.hit ?? false, streak: stepStreak(rows.filter((r) => r.email === viewer && r.hit).map((r) => r.date), today) },
  };
}

export function pollResults(options: string[], votes: { email: string; option: number }[], viewer: string) {
  const total = votes.length;
  return {
    total,
    options: options.map((label, i) => {
      const n = votes.filter((v) => v.option === i).length;
      return { label, votes: n, pct: total ? Math.round((100 * n) / total) : 0, mine: votes.some((v) => v.email === viewer && v.option === i) };
    }),
  };
}

export type Celebration = { id: string; type: "birthday" | "anniversary"; email: string; name: string; date: string; today: boolean; team: string | null; years?: number };

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// "MM-DD" in a given year; Feb 29 falls on Feb 28 in other years so nobody's day is skipped.
const onYear = (mmdd: string, y: number) => `${y}-${mmdd === "02-29" && !leap(y) ? "02-28" : mmdd}`;

// Birthdays (Zoho People's date first, then an admin-entered one; never for someone who hid it)
// and work anniversaries in the next `days` days. Nobody who has left.
export function celebrationsFor(employees: EmployeeRow[], today: string, zoho: Map<string, ZohoPerson> = new Map(), days = 7): Celebration[] {
  const year = Number(today.slice(0, 4));
  const next = (mmdd: string) => {
    const thisYear = onYear(mmdd, year);
    return thisYear >= today ? thisYear : onYear(mmdd, year + 1);
  };
  const until = shift(today, days - 1);
  const out: Celebration[] = [];
  for (const e of employees) {
    if (e.leftOn) continue;
    const z = zoho.get(e.email.toLowerCase());
    const team = z?.team ?? null;
    const birthday = z?.birthday ?? e.birthday ?? null;
    if (!e.hideBirthday && birthday && /^\d{2}-\d{2}$/.test(birthday)) {
      const date = next(birthday);
      if (date <= until) out.push({ id: `birthday-${e.email}-${date}`, type: "birthday", email: e.email, name: firstName(e), date, today: date === today, team });
    }
    if (e.joinedOn && /^\d{4}-\d{2}-\d{2}$/.test(e.joinedOn)) {
      const date = next(e.joinedOn.slice(5));
      const years = Number(date.slice(0, 4)) - Number(e.joinedOn.slice(0, 4));
      if (years >= 1 && date <= until) out.push({ id: `anniversary-${e.email}-${date}`, type: "anniversary", email: e.email, name: firstName(e), date, today: date === today, team, years });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
