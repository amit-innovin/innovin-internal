// Admin › Audit log (board: AdminCommandK): pure rules for the page. No Node or React imports.
import type { AuditKind } from "./types";

export type AuditView = {
  id: string; at: string; by: string; byName: string; kind: AuditKind; about: string | null; aboutName: string | null;
  what: string; from: string; to: string; note: string; link: string;
};
export type AuditData = { rows: AuditView[]; admins: { email: string; name: string }[] };

export const AUDIT_KINDS: [AuditKind, string][] = [
  ["role", "Role"], ["exempt", "Exempt"], ["left", "Left"], ["fix", "Attendance fix"], ["leave", "Leave"], ["claim", "Claim"],
  ["owner", "Device owner"], ["device", "Device status"], ["speakup", "Speak up status"], ["feed", "Feed removal"], ["office", "Office settings"],
];
export const kindLabel = (k: AuditKind) => AUDIT_KINDS.find(([x]) => x === k)?.[1] ?? k;

export type AuditWhen = "today" | "7" | "30" | "all";
export const AUDIT_WHEN: [AuditWhen, string][] = [["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["all", "All time"]];

const DAY = 86_400_000;
const IST = 5.5 * 3600_000;
/** The IST calendar day of an instant. */
export const istDay = (iso: string) => new Date(Date.parse(iso) + IST).toISOString().slice(0, 10);

/** The first instant a "When" chip covers, as ISO (IST midnight), from today's IST date. */
export function auditSince(when: AuditWhen, today: string): string {
  if (when === "all") return "1970-01-01T00:00:00.000Z";
  const back = when === "today" ? 0 : Number(when) - 1;
  return new Date(Date.parse(`${today}T00:00:00Z`) - back * DAY - IST).toISOString();
}

export type AuditFilter = { about?: string; by?: string; kind?: AuditKind | "all"; q?: string };

export function filterAudit(rows: AuditView[], f: AuditFilter): AuditView[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.filter((r) =>
    (!f.about || r.about === f.about) && (!f.by || r.by === f.by) && (!f.kind || f.kind === "all" || r.kind === f.kind) &&
    (!q || [r.byName, r.aboutName ?? "", r.what, r.note, r.from, r.to].join(" ").toLowerCase().includes(q)));
}

const fmt = (o: Intl.DateTimeFormatOptions, iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", ...o }).format(new Date(iso));

/** "11:02 am" */
export const auditTime = (iso: string) => fmt({ hour: "numeric", minute: "2-digit", hour12: true }, iso).toLowerCase();

/** "Today · Thu 10 Dec", "Yesterday · Wed 9 Dec", "Tue 8 Dec" */
export function dayHeading(day: string, today: string) {
  const label = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${day}T00:00:00Z`)).replace(",", "");
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
  return day === today ? `Today · ${label}` : day === yesterday ? `Yesterday · ${label}` : label;
}

/** Rows grouped by IST day, newest first (rows arrive newest first). */
export function groupByDay(rows: AuditView[], today: string) {
  const groups: { day: string; label: string; rows: AuditView[] }[] = [];
  for (const r of rows) {
    const day = istDay(r.at);
    const g = groups[groups.length - 1];
    if (g && g.day === day) g.rows.push(r);
    else groups.push({ day, label: dayHeading(day, today), rows: [r] });
  }
  return groups;
}

/** "You" for the signed-in admin. */
export const byLabel = (r: AuditView, me: string) => (r.by === me.toLowerCase() ? "You" : r.byName);
