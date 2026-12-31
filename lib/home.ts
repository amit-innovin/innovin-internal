// Pure rules behind Home (TodayPhone / TodayDesktop): what's still to do today, where each thing
// sits on the 8 am–8 pm day bar, the snack sheet's short list, the days you can ask to fix from
// Home, and who just arrived. No React here, so all of it is unit-tested.
import type { DaysView } from "./days";
import type { FeedPost } from "./feed";
import type { SnackRow, Snacks, Tea } from "./queries";

export const DAY_START = 8 * 60;
export const DAY_END = 20 * 60;

// Minutes since midnight, office time, of an ISO instant or an "HH:MM" office clock.
export const istMinutes = (iso: string) => {
  const d = new Date(Date.parse(iso) + 5.5 * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
export const clockMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);

// Where a time of day sits on the bar, as a percentage (clamped to the bar's ends).
export const barPct = (minutes: number) => Math.round(Math.max(0, Math.min(1, (minutes - DAY_START) / (DAY_END - DAY_START))) * 1000) / 10;

// "4:00", "3:30 pm" style labels for the bar.
export const shortClock = (minutes: number) => {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return m === 0 ? `${h % 12 || 12}` : `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
};

export type HomeItem = {
  key: string;
  label: string;
  minutes: number;
  // Something you can answer today (counts towards "N to do"); events are only shown.
  todo: boolean;
  done: boolean;
};

type Poll = Extract<FeedPost, { type: "poll" }>;
type Event = Extract<FeedPost, { type: "event" }>;

// Today's things, in time order: marking attendance, the snack order, the tea round, polls that
// close today, and today's events. A thing that has passed without being answered stays on the
// bar but no longer counts as to do.
export function homeItems(input: { days: DaysView; tea?: Tea | null; snacks?: Snacks | null; posts: FeedPost[] }): HomeItem[] {
  const { days, tea, snacks, posts } = input;
  const items: HomeItem[] = [];
  const today = days.days.find((d) => d.date === days.today);
  const markable = !!today && today.working && !today.closed && !today.leave;
  if (days.me || markable) {
    items.push({ key: "mark", label: days.me ? "Marked" : "Mark", minutes: days.me ? istMinutes(days.me.at) : 9 * 60 + 30, todo: true, done: !!days.me });
  }
  // Tea and snacks are for people in the office: a remote day drops them unless already answered.
  const office = !days.me || days.me.mode === "office";
  const menu = snacks?.shelf.some((x) => !x.offToday) ?? false;
  // Both need an office check-in, so until you're marked they show on the bar but aren't to do yet.
  const can = days.me?.mode === "office";
  if (snacks && menu && (snacks.today.open || snacks.today.ordered || snacks.today.mine) && (office || !!snacks.today.mine)) {
    const at = clockMinutes(snacks.today.orderAt);
    const picked = !!snacks.today.mine;
    items.push({ key: "snack", label: `Snack ${shortClock(at)}`, minutes: at, todo: (snacks.today.open && can) || picked, done: picked });
  }
  if (tea?.round && (tea.round.open || tea.mine !== null) && (office || tea.mine !== null)) {
    const at = clockMinutes(tea.round.at);
    items.push({ key: "tea", label: `Tea ${shortClock(at)}`, minutes: at, todo: can || tea.mine !== null, done: tea.mine !== null });
  }
  for (const p of posts) {
    if (p.type === "poll" && p.closesAt && istDay(p.closesAt) === days.today) {
      const voted = p.options.some((o) => o.mine);
      if (!p.closed || voted) items.push({ key: p.id, label: `Poll ${shortClock(istMinutes(p.closesAt))}`, minutes: istMinutes(p.closesAt), todo: true, done: voted });
    }
    if (p.type === "event" && !p.cancelled && istDay(p.startsAt) === days.today) {
      const short = p.title.length > 14 ? `${p.title.slice(0, 13)}…` : p.title;
      items.push({ key: p.id, label: `${short} ${shortClock(istMinutes(p.startsAt))}`, minutes: istMinutes(p.startsAt), todo: false, done: p.mine });
    }
  }
  return items.sort((a, b) => a.minutes - b.minutes);
}

// Where each label goes under the bar, so neighbours never print over each other: the first row with
// room, and turned back to end at its dot only when it would run off the right edge. Widths are
// estimates in px for the narrowest bar at that size, so real screens have a little to spare.
export function layoutMarks<T extends { label: string; minutes: number }>(items: T[], wide: boolean): (T & { row: number; end: boolean })[] {
  const bar = wide ? 520 : 270, char = wide ? 7 : 6.5, dot = 7, gap = 6;
  const rows: { from: number; to: number }[][] = [[], [], []];
  return items.map((item) => {
    const x = (barPct(item.minutes) / 100) * bar, w = item.label.length * char;
    const end = x - dot + w > bar + 10;
    const from = end ? x + dot - w : x - dot, to = from + w;
    const free = rows.findIndex((r) => r.every((s) => to + gap <= s.from || from >= s.to + gap));
    const row = free < 0 ? rows.length - 1 : free;
    rows[row].push({ from, to });
    return { ...item, row, end };
  });
}

export function todoState(items: HomeItem[]) {
  const todos = items.filter((i) => i.todo);
  const left = todos.filter((i) => !i.done).length;
  return { left, allDone: todos.length > 0 && left === 0 };
}

// The poll to answer on Home: open, closing soonest (today's first), not yet voted.
export function pollToShow(posts: FeedPost[], today: string): Poll | null {
  const open = posts.filter((p): p is Poll => p.type === "poll" && !p.closed);
  const todays = open.filter((p) => p.closesAt && istDay(p.closesAt) === today);
  const pick = (list: Poll[]) => list.sort((a, b) => (a.closesAt ?? "9").localeCompare(b.closesAt ?? "9"))[0] ?? null;
  return pick(todays) ?? pick(open.filter((p) => !p.options.some((o) => o.mine)));
}

// The next event, and how many more there are tomorrow and in the next 7 days.
export function eventsAhead(posts: FeedPost[], today: string, now: number) {
  const ahead = posts.filter((p): p is Event => p.type === "event" && !p.cancelled && Date.parse(p.endsAt ?? p.startsAt) > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const next = ahead[0] ?? null;
  const rest = ahead.slice(1);
  const tomorrow = istDay(new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString());
  const weekEnd = istDay(new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString());
  return {
    next,
    tomorrow: rest.filter((p) => istDay(p.startsAt) === tomorrow).length,
    week: rest.filter((p) => istDay(p.startsAt) <= weekEnd).length,
  };
}

// The snack sheet's short list: your pick first, then today's popular items, then the rest, up to `limit`.
export function topSnacks(snacks: Snacks, limit = 6): SnackRow[] {
  const items = snacks.shelf.filter((x) => !x.offToday);
  const rank = (x: SnackRow) => (x.id === snacks.today.mine ? -2 : snacks.today.popular.includes(x.id) ? -1 : 0);
  return items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => rank(a.x) - rank(b.x) || snacks.today.popular.indexOf(a.x.id) - snacks.today.popular.indexOf(b.x.id) || a.i - b.i)
    .slice(0, limit)
    .map(({ x }) => x);
}

type DayRow = DaysView["days"][number];

// The days Home offers in "Request a fix": your last `n` past working days you can still ask about,
// newest first. Pass the previous month's days too, so the 1st of a month still has choices.
export function recentFixDays(rows: DayRow[], n = 3): DayRow[] {
  return [...rows]
    .filter((d) => d.fixable && d.working && !d.closed && !d.leave)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, n);
}

// What a fix could change a day to, from what was recorded (the other of office and remote).
export const fixTarget = (mode: DayRow["mode"]): "office" | "remote" => (mode === "office" ? "remote" : "office");

// Someone in the office now who wasn't at the last look (null on the first look: nobody "arrives").
export function justArrived(before: string[] | null, now: string[]): string | null {
  if (!before) return null;
  return now.find((name) => !before.includes(name)) ?? null;
}
