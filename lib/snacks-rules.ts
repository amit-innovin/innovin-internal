export const SNACK_ORDER_KEY = "snackOrder";
export const SNACK_ORDER_EXTEND_KEY = "snackOrderExtend";

// Tea rounds and the daily snack pick (prototype: docs/design/m3/, Snacks). Pure, IST clock times.
import type { TeaRound } from "./types";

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

/** A round (or today's order) that already happened can't be moved today (owner decision, 30 Dec 2026). */
export function endedToday(t: SnackTimes, clock: string, ordered: boolean) {
  return { am: t.amAt <= clock, pm: t.pmAt <= clock, order: ordered };
}

/** A typed new cut-off must be later than both the current one and now. Null when fine, else the floor. */
export function extendFloor(currentOrderAt: string, clock: string, wanted: string): string | null {
  const floor = currentOrderAt > clock ? currentOrderAt : clock;
  return wanted > floor ? null : floor;
}

export function pickCounts(picks: { itemId: string; voterRef?: string }[], itemIds: string[]): Record<string, number> {
  return Object.fromEntries(itemIds.map((id) => [id, picks.filter((p) => p.itemId === id).length]));
}

// Home's tea row: only while a round is still on today, and only once you've checked in.
export const teaToShow = (tea: { round: unknown } | null | undefined, inOffice: boolean) => inOffice && !!tea?.round;

// The menu. ₹50 a head is the owner's budget per person; the sections are the canvas's, in its order,
// and an item with none shows under "Other".
export const SNACK_BUDGET = 50;
export const SNACK_SECTIONS = ["savoury", "sweet", "bakery", "healthy", "drinks"] as const;
export const SECTION_LABEL: Record<(typeof SNACK_SECTIONS)[number] | "other", string> = { savoury: "Savoury", sweet: "Sweet", bakery: "Bakery", healthy: "Healthy", drinks: "Drinks", other: "Other" };

type SettleItem = { id: string; status: string; minQty?: number | null };
type SettlePick = { itemId: string; voterRef: string; backupId: string | null };
export type Settled = {
  // What each person ends up with (null: nothing, e.g. a deal fell short and the backup is gone).
  final: Record<string, string | null>;
  // Final quantities to order, per shelf item.
  counts: Record<string, number>;
  // Group deals that fell short: how many joined.
  short: Record<string, number>;
};

// Settles today's picks into an order. A group deal happens only if at least its minimum joined;
// otherwise everyone who joined gets their backup. Backups are plain items, so this is one pass.
// A pick (or backup) for something no longer on the shelf gets nothing.
export function settleOrder(items: SettleItem[], picks: SettlePick[]): Settled {
  const shelf = new Map(items.filter((i) => i.status === "shelf").map((i) => [i.id, i]));
  const joined = pickCounts(picks, [...shelf.keys()]);
  const short: Record<string, number> = {};
  for (const [id, item] of shelf) if (item.minQty && joined[id] < item.minQty) short[id] = joined[id];
  const final: Record<string, string | null> = {};
  for (const p of picks) {
    let got: string | null = shelf.has(p.itemId) ? p.itemId : null;
    if (got && got in short) got = p.backupId && shelf.has(p.backupId) && !shelf.get(p.backupId)!.minQty ? p.backupId : null;
    final[p.voterRef] = got;
  }
  const counts = Object.fromEntries([...shelf.keys()].map((id) => [id, 0]));
  for (const got of Object.values(final)) if (got) counts[got] += 1;
  return { final, counts, short };
}

// "Popular today": the most-picked items, at least two picks each, most first (ties by name order given).
export function popularToday(counts: Record<string, number>, limit = 3): string[] {
  return Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}
