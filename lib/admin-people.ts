// Admin › People (board: AdminPeople), the parts with rules: what a day's fixer may do, how Zoho
// People's attendance reads against the app, the "x/8" tag, the snapshot stepper and birthdays.
// Pure: no React, no store.
import type { DayMode } from "./types";

export type DayKind = "office" | "remote" | "leave" | "closed" | "none" | "future";

export const MODE_WORD: Record<"office" | "remote" | "leave" | "none", string> = { office: "Office", remote: "Remote", leave: "Leave", none: "Not marked" };
export const modeWord = (m: DayMode | "leave" | null | undefined) => MODE_WORD[m ?? "none"];

// What one cell shows. Closed and future come first: neither can hold a mark.
export function dayKind(d: { closed: string | null; future: boolean }, mark: "office" | "remote" | "leave" | undefined): DayKind {
  if (d.closed) return "closed";
  if (d.future) return "future";
  return mark ?? "none";
}

// Why a day's fixer can't change it ("" when it can).
export function fixBlock(kind: DayKind, closed: string | null) {
  if (kind === "closed") return closed?.startsWith("Office closed:") ? `${closed}.` : `Office closed: ${closed ?? "not a working day"}.`;
  if (kind === "future") return "You can’t mark a future day.";
  if (kind === "leave") return "That day is leave from Zoho People. It can only change there.";
  return "";
}

// Zoho People's attendance word for a day, cut down to the three the app can compare.
export type ZohoWord = "Present" | "Absent" | "Leave";
export function zohoWord(status: string | null, checkIn: string | null): ZohoWord | null {
  const w = (status ?? "").trim().toLowerCase();
  if (/leave/.test(w)) return "Leave";
  if (/present|remote|wfh|work from home/.test(w) || checkIn) return "Present";
  if (/absent/.test(w)) return "Absent";
  return null; // weekends, holidays and words the app can't read against a mark
}

// Whether Zoho's word disagrees with what the app has for that day.
export function zohoDiffers(word: ZohoWord | null, mode: "office" | "remote" | "leave" | null) {
  if (!word) return false;
  if (word === "Present") return mode === null || mode === "leave";
  if (word === "Absent") return mode === "office" || mode === "remote";
  return mode !== "leave";
}

// "Use Zoho’s" sets the day Zoho's way: Present is an office day, Absent clears it. Leave can't be set here.
export const zohoMode = (word: ZohoWord): "office" | "none" | null => (word === "Present" ? "office" : word === "Absent" ? "none" : null);

// The grid's progress tag: "5/8", green from the target; "12d" for someone exempt or with no target.
export function progressTag(office: number, target: number | null, exempt: boolean) {
  if (exempt || target === null) return { text: `${office}d`, bg: "#EBEEF4", fg: "#181C20" };
  return office >= target ? { text: `${office}/${target}`, bg: "#CDEBD6", fg: "#0B3D1F" } : { text: `${office}/${target}`, bg: "#EEF3F8", fg: "#181C20" };
}

// Whole days since a request came in ("waiting 3 d", red from 2).
export function waitingDays(since: string, now: number) {
  const d = Math.max(0, Math.floor((now - Date.parse(since)) / 86_400_000));
  return { text: d < 1 ? "waiting under 1 d" : `waiting ${d} d`, late: d >= 2 };
}

// The snapshot stepper: half days, 0 to 365.
export const snapStep = (v: number | null | undefined, dir: 1 | -1) => Math.min(365, Math.max(0, (v ?? 0) + dir * 0.5));

const MAX_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// An admin-entered birthday from the Day and Month selects: the "MM-DD" to save, or why it can't be.
export function birthdayInput(day: string, month: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (!day && !month) return { ok: true, value: null };
  if (!day || !month) return { ok: false, error: "Pick both a day and a month, or clear both." };
  if (Number(day) > MAX_DAY[Number(month) - 1]) return { ok: false, error: `${MONTH_NAMES[Number(month) - 1]} doesn’t have ${day} days.` };
  return { ok: true, value: `${month.padStart(2, "0")}-${day.padStart(2, "0")}` };
}

// The steps offset field: a whole number from 0 to 10,000.
export function offsetInput(v: string): number | null {
  const n = Number(v);
  return v.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 10_000 ? n : null;
}

// The day the panel's "Fix a day" opens on: the last working day before today in that month
// (or the month's last working day for a past month).
export function lastWorkday(days: { date: string; closed: string | null }[], today: string) {
  const open = days.filter((d) => !d.closed && d.date < today);
  return open.length ? open[open.length - 1].date : null;
}
