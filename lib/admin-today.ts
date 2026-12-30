// Admin Today (board: AdminToday): pure helpers for the "Needs you" cards and the Team today list.
// No Node or React imports, so the server and the page share them.

/** "Sana Nair" → "Sana N."; one word stays as it is. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Someone";
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || "them";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-31" → "Thu 31 Dec". */
export function dayShort(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
/** One day, or "Thu 31 Dec – Fri 1 Jan". */
export const dayRange = (from: string, to: string) => (from === to ? dayShort(from) : `${dayShort(from)} – ${dayShort(to)}`);

/** How long something has waited: "30 m", "5 h", "2 d". */
export function waitLabel(since: string, now: number): string {
  const mins = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (mins < 60) return `${Math.max(1, mins)} m`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h`;
  return `${Math.floor(mins / (24 * 60))} d`;
}
/** Waiting two days or more turns the label red. */
export const waitedLong = (since: string, now: number) => now - Date.parse(since) >= 2 * 86_400_000;

/** A short quote of free text: one line, at most `max` characters. */
export function excerpt(text: string, max = 90): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

/** "₹2,370" from whole paise. */
export const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

// The board's order of kinds; urgent cards come first whatever their kind.
export const NEED_ORDER = ["speak", "leave", "fix", "claims", "reported", "snack", "device", "announcement", "feedback", "wifi", "invite"] as const;
export type NeedKind = (typeof NEED_ORDER)[number];

/** Urgent first, then the board's order, then oldest first. */
export function sortNeeds<T extends { kind: NeedKind; urgent: boolean; since: string | null }>(items: T[]): T[] {
  const rank = (k: NeedKind) => NEED_ORDER.indexOf(k);
  return [...items].sort((a, b) =>
    Number(b.urgent) - Number(a.urgent) || rank(a.kind) - rank(b.kind) || (a.since ?? "9").localeCompare(b.since ?? "9"));
}

/** "Later" hides a card until 9 am IST the next day. */
export function nextNineIST(now: number): string {
  const ist = new Date(now + 5.5 * 3_600_000);
  const next = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1, 9, 0) - 5.5 * 3_600_000;
  return new Date(next).toISOString();
}

// Card ids: a kind, optionally ":" and an id (letters, digits and _ . @ : -), at most 160 characters.
const ID_RE = /^[a-z-]{2,20}(:[A-Za-z0-9_.@:-]{1,120})?$/;
export const validNeedId = (v: unknown): v is string => typeof v === "string" && v.length <= 160 && ID_RE.test(v);

// Team today.
export type RosterShow = "all" | "office" | "remote" | "leave" | "out";
export const ROSTER_SHOWS: RosterShow[] = ["all", "office", "remote", "leave", "out"];
export const parseShow = (v: string | null): RosterShow => (ROSTER_SHOWS.includes(v as RosterShow) ? (v as RosterShow) : "all");
const STATE_ORDER = ["office", "remote", "leave", null] as const;
type RosterPerson = { name: string; today: "office" | "remote" | "leave" | null };
const showOf = (p: RosterPerson): Exclude<RosterShow, "all"> => p.today ?? "out";
/** Office, remote, leave, then not in; by name within each. */
export function rosterList<T extends RosterPerson>(people: T[], show: RosterShow): T[] {
  return people
    .filter((p) => show === "all" || showOf(p) === show)
    .sort((a, b) => STATE_ORDER.indexOf(a.today) - STATE_ORDER.indexOf(b.today) || a.name.localeCompare(b.name));
}
export function rosterCounts(people: RosterPerson[]): Record<RosterShow, number> {
  const c: Record<RosterShow, number> = { all: people.length, office: 0, remote: 0, leave: 0, out: 0 };
  for (const p of people) c[showOf(p)]++;
  return c;
}

/** Group deals still short while the order is open: "needs 1 more pick". */
export function shortDeals<T extends { id: string; name: string; min?: number | null; joined?: number; offToday?: boolean }>(shelf: T[]): (T & { missing: number })[] {
  return shelf
    .filter((x) => !x.offToday && !!x.min && (x.joined ?? 0) < x.min)
    .map((x) => ({ ...x, missing: (x.min as number) - (x.joined ?? 0) }));
}
