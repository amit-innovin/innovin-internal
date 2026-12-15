export const SNACK_ORDER_KEY = "snackOrder";
export const SNACK_ORDER_EXTEND_KEY = "snackOrderExtend";

// Tea rounds and the daily snack pick (prototype: docs/design/m3/, Snacks). Pure, IST clock times.
import type { SnackSection, TeaRound } from "./types";

// The menu (design SnacksPhone / SnacksDesktop): sections in menu order, and what the company covers.
export const SNACK_SECTIONS: [SnackSection, string][] = [["savoury", "Savoury"], ["sweet", "Sweet"], ["bakery", "Bakery"], ["healthy", "Healthy"], ["drinks", "Drinks"]];
export const isSnackSection = (v: unknown): v is SnackSection => SNACK_SECTIONS.some(([k]) => k === v);
export const SNACK_COVER_RUPEES = 50;
export const POPULAR_DAYS = 7;

// Popular: the three most picked items over the last week, each picked by at least two people.
// Only a flag reaches members, never a count.
export function popularIds(picks: { itemId: string }[], shelfIds: string[]): string[] {
  const n = new Map<string, number>();
  for (const p of picks) if (shelfIds.includes(p.itemId)) n.set(p.itemId, (n.get(p.itemId) ?? 0) + 1);
  return [...n].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([id]) => id);
}

export type SnackTimes = { amAt: string; amClose: string; pmAt: string; pmClose: string; orderAt: string };
// Owner ruling: two tea rounds, 11:00 (answers by 10:45) and 4 PM (answers by 3:30); the snack
// order goes in at 3:30 PM (15:30). Admins can change all five or extend today's cutoff.
export const DEFAULT_SNACK_TIMES: SnackTimes = { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "15:30" };

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// Each round's answers close before it, and the morning round is served before the afternoon
// round's answers close, so both rounds can actually be answered.
export const validTimes = (t: Partial<SnackTimes>): t is SnackTimes =>
  [t.amAt, t.amClose, t.pmAt, t.pmClose, t.orderAt].every((v) => typeof v === "string" && HHMM.test(v)) && t.amClose! < t.amAt! && t.pmClose! < t.pmAt! && t.amAt! <= t.pmClose!;

export const istClock = (now: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);

export type Round = { id: TeaRound; at: string; closesAt: string; open: boolean; next: TeaRound | null };

// The round that matters now: the morning one until it's served, then the afternoon one, then none.
export function currentRound(now: Date, t: SnackTimes): Round | null {
  const clock = istClock(now);
  if (clock < t.amAt) return { id: "am", at: t.amAt, closesAt: t.amClose, open: clock < t.amClose, next: "pm" };
  if (clock < t.pmAt) return { id: "pm", at: t.pmAt, closesAt: t.pmClose, open: clock < t.pmClose, next: null };
  return null;
}

export const pickOpen = (now: Date, t: SnackTimes, orderedToday: boolean) => !orderedToday && istClock(now) < t.orderAt;

// Extends today's snack order cutoff from whichever is later: the current cutoff or the current IST time.
export function extendCutoff(currentOrderAt: string, now: Date, addMinutes: number): string {
  const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  const base = Math.max(toMin(currentOrderAt), toMin(istClock(now)));
  const next = Math.min(23 * 60 + 59, base + Math.max(1, Math.round(addMinutes)));
  return `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
}

export function pickCounts(picks: { itemId: string; voterRef?: string }[], itemIds: string[]): Record<string, number> {
  return Object.fromEntries(itemIds.map((id) => [id, picks.filter((p) => p.itemId === id).length]));
}

// Home's tea row: only while a round is still on today, and only once you've checked in.
export const teaToShow = (tea: { round: unknown } | null | undefined, checkedIn: boolean) => checkedIn && !!tea?.round;
