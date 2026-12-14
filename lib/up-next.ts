// Today's "Up next" (board: TodayPhone "Up next"): the day bar's marks, what's left to do, the
// all-done moment and the "more events" line. Pure, so unit tests pin them down on any weekday.
import type { FeedPost } from "./feed";
import { upNextAnnouncements } from "./feed-rules";
import { addDays, weekdayIndex } from "./office-days";

const IST_MS = 5.5 * 3600_000;
// The working day the bar covers: 8 am to 8 pm.
const DAY_START = 8 * 60, DAY_END = 20 * 60;
const MARK_AT = 9 * 60 + 30;

export const istDate = (iso: string) => new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 10);
export const istMinutes = (iso: string) => { const d = new Date(Date.parse(iso) + IST_MS); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

// Where a time of day sits on the bar, in percent: 8:00 is 0, 20:00 is 100, clamped.
export const dayPct = (min: number) => Math.max(0, Math.min(1, (min - DAY_START) / (DAY_END - DAY_START))) * 100;

// "9:30", "4", "3:05": the board's short labels.
export function shortTime(min: number) {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return m ? `${h % 12 || 12}:${String(m).padStart(2, "0")}` : `${h % 12 || 12}`;
}

export type DayMark = { key: "mark" | "snack" | "tea" | "poll"; label: string; time: string; pct: number; done: boolean; row: 0 | 1 };

// Marks for what's on today; something that isn't there today has no mark. Labels alternate
// between two rows in time order so neighbours don't collide.
export function dayMarks(input: {
  marked: boolean;
  snack: { cutoff: string; picked: boolean } | null;
  tea: { at: string; answered: boolean } | null;
  poll: { closesAt: string; voted: boolean } | null;
}): DayMark[] {
  const raw: { key: DayMark["key"]; min: number; label: string; done: boolean }[] = [
    { key: "mark", min: MARK_AT, label: input.marked ? "Marked" : "Mark", done: input.marked },
  ];
  if (input.snack) { const min = minutesOf(input.snack.cutoff); raw.push({ key: "snack", min, label: `Snack ${shortTime(min)}`, done: input.snack.picked }); }
  if (input.tea) { const min = minutesOf(input.tea.at); raw.push({ key: "tea", min, label: `Tea ${shortTime(min)}`, done: input.tea.answered }); }
  if (input.poll) { const min = istMinutes(input.poll.closesAt); raw.push({ key: "poll", min, label: `Poll ${shortTime(min)}`, done: input.poll.voted }); }
  return raw
    .sort((a, b) => a.min - b.min)
    .map((m, i) => ({ key: m.key, label: m.label, time: shortTime(m.min), pct: dayPct(m.min), done: m.done, row: (i % 2) as 0 | 1 }));
}

// What's shown in Up next and whether you've answered it. null = not shown.
export type UpNextState = {
  tea: { id: string; open: boolean; answered: boolean } | null;
  polls: { id: string; voted: boolean }[];
  event: { id: string; going: boolean } | null;
  snack: { open: boolean; picked: boolean } | null;
};

// One entry per shown thing: left = still waiting for you, done = answered, closed = can't be
// answered any more (a round or order that closed unanswered).
export type TodoItem = { id: string; status: "left" | "done" | "closed" };

export function todoItems(s: UpNextState): TodoItem[] {
  const items: TodoItem[] = [];
  const add = (id: string, answered: boolean, open: boolean) => items.push({ id, status: answered ? "done" : open ? "left" : "closed" });
  if (s.tea) add(`tea:${s.tea.id}`, s.tea.answered, s.tea.open);
  for (const p of s.polls) add(`poll:${p.id}`, p.voted, true);
  if (s.event) add(`event:${s.event.id}`, s.event.going, true);
  if (s.snack) add("snack", s.snack.picked, s.snack.open);
  return items;
}

export function progress(items: TodoItem[]): { left: number; done: number } {
  return { left: items.filter((i) => i.status === "left").length, done: items.filter((i) => i.status === "done").length };
}

export const leftText = (left: number) => (left ? `${left} to do` : "All done");

// True only when your answer cleared the list on this page: the same things are shown before and
// after, nothing is left now, and one of them went from waiting to answered. Never on first load,
// and not when the last thing closed, disappeared or was swapped for one already answered.
export function justFinished(prev: TodoItem[] | null, next: TodoItem[]): boolean {
  if (!prev || !prev.some((i) => i.status === "left") || next.some((i) => i.status === "left")) return false;
  const ids = (l: TodoItem[]) => l.map((i) => i.id).sort().join("|");
  if (ids(prev) !== ids(next)) return false;
  return prev.some((p) => p.status === "left" && next.find((n) => n.id === p.id)?.status === "done");
}

// Events beyond the one Up next shows: tomorrow, and the rest of this week (Mon to Sun, IST).
export function moreEvents(events: { id: string; startsAt: string; cancelled: boolean }[], shownId: string | null, today: string, now: number) {
  const tomorrowDate = addDays(today, 1);
  const weekEnd = addDays(today, 6 - weekdayIndex(today));
  let tomorrow = 0, week = 0;
  for (const e of events) {
    if (e.cancelled || e.id === shownId || Date.parse(e.startsAt) <= now) continue;
    const d = istDate(e.startsAt);
    if (d === tomorrowDate) tomorrow++;
    else if (d >= today && d <= weekEnd) week++;
  }
  return { tomorrow, week };
}

const events = (n: number) => `${n} more event${n === 1 ? "" : "s"}`;
export function moreEventsLine({ tomorrow, week }: { tomorrow: number; week: number }): string | null {
  if (tomorrow && week) return `${events(tomorrow)} tomorrow, ${week} this week`;
  if (tomorrow) return `${events(tomorrow)} tomorrow`;
  if (week) return `${events(week)} this week`;
  return null;
}

type Poll = Extract<FeedPost, { type: "poll" }>;
type Event = Extract<FeedPost, { type: "event" }>;

// The rows: active announcements, the first open poll you haven't voted in (or the one already on
// screen, so its results show in place after you vote), and the next event.
export function upNextItems(posts: FeedPost[], today: string, now: number, keep: string[]) {
  const announcements = upNextAnnouncements(posts, today, now);
  const open = posts.filter((p): p is Poll => p.type === "poll" && !p.closed);
  const kept = open.find((p) => keep.includes(p.id));
  const polls = kept ? [kept] : open.filter((p) => !p.options.some((o) => o.mine)).slice(0, 1);
  const event = posts.filter((p): p is Event => p.type === "event" && !p.cancelled && Date.parse(p.startsAt) > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;
  return { announcements, polls, event };
}
