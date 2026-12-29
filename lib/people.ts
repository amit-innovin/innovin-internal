// Pure rules behind member People (boards PeoplePhone / PeopleDesktop): filtering, team or A–Z
// groups, the profile's three facts, whether you can say hi to someone, and the board's wording
// for Say hi. No React here, so all of it is unit-tested.
import type { DirectoryPerson, Today } from "./around";
import { INVITES } from "./hi";
import { scheduleLabel } from "./office-days";
import type { HiKind } from "./types";

export type Show = "all" | "office" | "remote" | "leave";
export const SHOWS: [Show, string][] = [["all", "Everyone"], ["office", "In office"], ["remote", "Remote"], ["leave", "On leave"]];
export const parseShow = (v: string | null): Show => (v === "office" || v === "remote" || v === "leave" ? v : "all");

export const STATUS: Record<Exclude<Today, null>, string> = { office: "In office", remote: "Remote", leave: "On leave" };

// Search by name or team; a filter other than Everyone leaves you out (you know where you are).
export function filterPeople(people: DirectoryPerson[], show: Show, q: string): DirectoryPerson[] {
  const needle = q.trim().toLowerCase();
  return people.filter((p) => (show === "all" || (p.today === show && !p.me))
    && (!needle || p.name.toLowerCase().includes(needle) || (p.team ?? "").toLowerCase().includes(needle)));
}

export const NO_TEAM = "Other";
// By team: one group per team, A–Z, with people without a team last. A–Z: one group.
export function groupPeople(people: DirectoryPerson[], byTeam: boolean): { title: string; people: DirectoryPerson[] }[] {
  const sorted = [...people].sort((a, b) => a.name.localeCompare(b.name));
  if (!byTeam) return sorted.length ? [{ title: "A–Z", people: sorted }] : [];
  const teams = new Map<string, DirectoryPerson[]>();
  for (const p of sorted) {
    const t = p.team?.trim() || NO_TEAM;
    teams.set(t, [...(teams.get(t) ?? []), p]);
  }
  return [...teams.entries()]
    .sort(([a], [b]) => (a === NO_TEAM ? 1 : b === NO_TEAM ? -1 : a.localeCompare(b)))
    .map(([title, list]) => ({ title, people: list }));
}

export const emptyText = (show: Show, q: string) => (q.trim()
  ? `Nobody matches "${q.trim()}".`
  : { all: "Nobody here yet.", office: "Nobody else is in the office yet.", remote: "Nobody is working remotely yet.", leave: "Nobody is on leave today." }[show]);

// "Tue, Thu" (or "Mon–Thu" for a run), from 0 = Monday … 6 = Sunday.
export const usualDays = (days: number[]) => (days.length ? scheduleLabel(days).replaceAll(" + ", ", ") : null);
export const rowLine = (p: DirectoryPerson, byTeam: boolean) => {
  const usual = usualDays(p.officeDays);
  return [byTeam ? null : p.team, usual ? `Usually ${usual}` : "Usual days not set"].filter(Boolean).join(" · ");
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const birthdayLabel = (p: Pick<DirectoryPerson, "birthday" | "birthdayHidden">) =>
  p.birthday ? `${Number(p.birthday.slice(3))} ${MONTHS[Number(p.birthday.slice(0, 2)) - 1]}` : p.birthdayHidden ? "Hidden" : "Not set";
export const yearsLabel = (years: number | null) => (years === null ? "Not set" : years === 0 ? "New this year" : `${years} ${years === 1 ? "year" : "years"}`);

export function facts(p: DirectoryPerson): { k: string; v: string }[] {
  return [
    { k: "Usually in", v: usualDays(p.officeDays) ?? "Not set" },
    { k: "Birthday", v: birthdayLabel(p) },
    { k: "At Innovin", v: yearsLabel(p.years) },
  ];
}

// What the profile offers for Say hi, in the order the board checks it.
export type HiState = "ok" | "me-off" | "not-office" | "they-off" | "limit";
export function hiState(p: Pick<DirectoryPerson, "today" | "sayHi">, me: { sayHi: boolean; inOffice: boolean; left: number }): HiState {
  if (!me.sayHi) return "me-off";
  if (!me.inOffice || p.today !== "office") return "not-office";
  if (!p.sayHi) return "they-off";
  if (me.left <= 0) return "limit";
  return "ok";
}

export const HI_OPTIONS: [HiKind, string, string][] = [
  ["wave", "Wave", "👋"], ["five", "High five", "🙌"], ["thanks", "Thanks!", "🙏"],
  ["chai", "Chai break?", "☕"], ["lunch", "Lunch together?", "🍱"], ["walk", "Walk?", "🚶"],
];
const optionLabel = (kind: HiKind) => HI_OPTIONS.find(([k]) => k === kind)![1];
export const isInvite = (kind: HiKind | null) => !!kind && INVITES.includes(kind);

// An invite's time: "now", "30" (minutes) or a quarter hour "HH:MM" between 9:00 and 19:00.
export type HiTime = string;
const clock12 = (min: number) => `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, "0")} ${min < 720 ? "am" : "pm"}`;
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const SLOT_FIRST = 9 * 60;
export const SLOT_LAST = 19 * 60;
// The earliest quarter hour still ahead, and the board's suggested later time (an hour or so ahead).
export const earliestSlot = (now: number) => Math.max(SLOT_FIRST, Math.ceil((now + 1) / 15) * 15);
export const suggestedSlot = (now: number) => Math.max(SLOT_FIRST, Math.ceil((now + 60) / 15) * 15);
export const timeWords = (t: HiTime) => (t === "now" ? "now" : t === "30" ? "in 30 min" : `at ${clock12(Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))}`);
export const slotLabel = (min: number) => clock12(min);

// "Send wave", "Send high five", "Send chai break invite"; "Pick one" / "Pick a time" until ready.
export function sendLabel(kind: HiKind | null, time: HiTime | null) {
  if (!kind) return "Pick one";
  if (isInvite(kind) && !time) return "Pick a time";
  return `Send ${optionLabel(kind).replace("?", "").replace("!", "").toLowerCase()}${isInvite(kind) ? " invite" : ""}`;
}

// The held toast: "Sending high five to Priya…", "Inviting Priya to lunch in 30 min…", and on a row "Waving at Priya…".
export function sendingText(kind: HiKind, first: string, time?: HiTime | null) {
  const label = optionLabel(kind).toLowerCase().replace("?", "").replace("!", "");
  if (isInvite(kind)) return `Inviting ${first} to ${label.replace(" together", "")}${time ? ` ${timeWords(time)}` : ""}…`;
  return `Sending ${label} to ${first}…`;
}
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
