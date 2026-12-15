// Pure event rules shared by the API, the Events list and the Event page (canvas: EventsPhone,
// EventsDesktop, EventPhone, EventDesktop). Times are ISO strings; days are IST calendar days.

export const HOUR = 3_600_000;
// The longest an event may run: anything longer is a typo in the end time.
export const MAX_EVENT_MS = 16 * HOUR;

// Older events have no end time: they count as an hour long (as their Google invite does).
export const eventEnd = (e: { startsAt: string; endsAt?: string | null }) =>
  e.endsAt && Date.parse(e.endsAt) > Date.parse(e.startsAt) ? e.endsAt : new Date(Date.parse(e.startsAt) + HOUR).toISOString();

// A valid end: after the start and at most MAX_EVENT_MS later.
export const validEnd = (startsAt: string, endsAt: string) => {
  const span = Date.parse(endsAt) - Date.parse(startsAt);
  return Number.isFinite(span) && span > 0 && span <= MAX_EVENT_MS;
};

export const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * HOUR).toISOString().slice(0, 10);

type Timed = { id: string; startsAt: string; endsAt?: string | null; cancelled?: boolean };

// Two events overlap when one starts before the other ends. Back to back isn't an overlap.
export const overlaps = (a: Timed, b: Timed) =>
  Date.parse(a.startsAt) < Date.parse(eventEnd(b)) && Date.parse(b.startsAt) < Date.parse(eventEnd(a));

// The first other event you're going to that clashes with this one (cancelled ones don't count).
export function clashWith<E extends Timed>(e: E, goingTo: E[]): E | null {
  return goingTo.find((o) => o.id !== e.id && !o.cancelled && !e.cancelled && overlaps(e, o)) ?? null;
}

// Minutes two events share, for "overlaps this lunch by 30 min".
export const overlapMinutes = (a: Timed, b: Timed) =>
  Math.max(0, Math.round((Math.min(Date.parse(eventEnd(a)), Date.parse(eventEnd(b))) - Math.max(Date.parse(a.startsAt), Date.parse(b.startsAt))) / 60_000));

// "1 h", "1.5 h", "45 min".
export function lengthLabel(e: { startsAt: string; endsAt?: string | null }) {
  const min = Math.round((Date.parse(eventEnd(e)) - Date.parse(e.startsAt)) / 60_000);
  return min < 60 ? `${min} min` : `${Math.round((min / 60) * 10) / 10} h`;
}

// Events grouped by IST day, in order (upcoming: soonest first; past: latest first).
export function byDay<E extends { startsAt: string }>(events: E[], order: "asc" | "desc" = "asc"): { day: string; items: E[] }[] {
  const sorted = [...events].sort((a, b) => (order === "asc" ? 1 : -1) * a.startsAt.localeCompare(b.startsAt));
  const groups: { day: string; items: E[] }[] = [];
  for (const e of sorted) {
    const day = istDay(e.startsAt);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(e);
    else groups.push({ day, items: [e] });
  }
  // Within a day, always by time.
  for (const g of groups) g.items.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return groups;
}

// IST dates from `from` for `n` days.
export function daysFrom(from: string, n: number) {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(start + i * 24 * HOUR).toISOString().slice(0, 10));
}

// The Monday of the IST week containing `day`.
export function weekStart(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 24 * HOUR).toISOString().slice(0, 10);
}

// "Add to Google Calendar": a template link, so nobody has to connect their calendar.
export function googleCalendarLink(e: { title: string; body: string; location: string; startsAt: string; endsAt?: string | null }, url: string) {
  const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${stamp(new Date(e.startsAt).toISOString())}/${stamp(eventEnd(e))}`,
    details: [e.body, url].filter(Boolean).join("\n\n"),
    location: e.location,
    ctz: "Asia/Kolkata",
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export const mapsLink = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

// "In 2 days", "Tomorrow", "In 3 h", "Starting now", "Happening now", "Ended".
export function countdown(e: { startsAt: string; endsAt?: string | null }, now: number) {
  const start = Date.parse(e.startsAt), end = Date.parse(eventEnd(e));
  if (now >= end) return "Ended";
  if (now >= start) return "Happening now";
  const min = Math.ceil((start - now) / 60_000);
  if (min <= 1) return "Starting now";
  if (min < 60) return `In ${min} min`;
  const days = Math.round((Date.parse(`${istDay(e.startsAt)}T00:00:00Z`) - Date.parse(`${istDay(new Date(now).toISOString())}T00:00:00Z`)) / (24 * HOUR));
  if (days === 0) return `In ${Math.round(min / 60)} h`;
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

export const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
};
