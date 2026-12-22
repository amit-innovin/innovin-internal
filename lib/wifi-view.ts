import type { Pic } from "./picture-choices";
import { picOf } from "./pictures";
import { store } from "./store";
import type { WifiCheckRow, WifiReply, WifiRow, WifiStatus } from "./types";

// What each side of the app sees of a Wi-Fi report.

const first = (name: string | null | undefined) => (name ? name.trim().split(/\s+/)[0] : null);

// Your own reports: how far they've got and what admins said. No email, and admins by first name.
export type MyWifiReport = {
  id: string; quality: "good" | "poor"; issue: string | null; area: string | null; note: string;
  downMbps: number | null; upMbps: number | null; delayMs: number | null; createdAt: string;
  status: WifiStatus | null; ackAt: string | null; ackBy: string | null; fixedAt: string | null; fixedBy: string | null; fixNote: string | null;
  followUp: string | null; followUpAt: string | null; followUpBy: string | null;
  reply: WifiReply | null; replyNote: string | null; replyAt: string | null; reopenedAt: string | null;
};
export const myWifiView = (rows: WifiRow[]): MyWifiReport[] => rows.map((r) => ({
  id: r.id, quality: r.quality, issue: r.issue ?? null, area: r.area ?? null, note: r.note,
  downMbps: r.downMbps, upMbps: r.upMbps, delayMs: r.delayMs ?? null, createdAt: r.createdAt,
  status: r.status ?? null, ackAt: r.ackAt ?? null, ackBy: first(r.ackBy), fixedAt: r.fixedAt ?? null, fixedBy: first(r.fixedBy), fixNote: r.fixNote ?? null,
  followUp: r.followUp ?? null, followUpAt: r.followUpAt ?? null, followUpBy: first(r.followUpBy),
  reply: r.reply ?? null, replyNote: r.replyNote ?? null, replyAt: r.replyAt ?? null, reopenedAt: r.reopenedAt ?? null,
}));

// Admins: every report with who sent it. Older reports carry no name and stay that way.
export type AdminWifiReport = Omit<MyWifiReport, "ackBy" | "fixedBy" | "followUpBy"> & {
  email: string | null; name: string | null; pic: Pic | null; ackBy: string | null; fixedBy: string | null; followUpBy: string | null;
};
export async function adminWifiView(rows: WifiRow[]): Promise<AdminWifiReport[]> {
  const people = new Map((await store.listEmployees()).map((e) => [e.email.toLowerCase(), e]));
  return rows.map((r) => ({
    ...myWifiView([r])[0],
    ackBy: r.ackBy ?? null, fixedBy: r.fixedBy ?? null, followUpBy: r.followUpBy ?? null,
    email: r.email ?? null,
    name: r.email ? people.get(r.email.toLowerCase())?.name ?? r.email : null,
    pic: r.email ? picOf(people.get(r.email.toLowerCase()), r.email) : null,
  }));
}

// Your own saved checks: speeds, time and area. No email.
export type MyWifiCheck = { id: string; createdAt: string; downMbps: number; upMbps: number | null; delayMs: number | null; area: string | null; reportId: string | null };
export const myCheckView = (c: WifiCheckRow): MyWifiCheck => ({
  id: c.id, createdAt: c.createdAt, downMbps: c.downMbps, upMbps: c.upMbps, delayMs: c.delayMs, area: c.area, reportId: c.reportId,
});

// Admins: today's checks with who ran them.
export type AdminWifiCheck = MyWifiCheck & { email: string; name: string; pic: Pic | null };
export async function adminCheckView(rows: WifiCheckRow[]): Promise<AdminWifiCheck[]> {
  const people = new Map((await store.listEmployees()).map((e) => [e.email.toLowerCase(), e]));
  return rows.map((c) => ({ ...myCheckView(c), email: c.email, name: people.get(c.email.toLowerCase())?.name ?? c.email, pic: picOf(people.get(c.email.toLowerCase()), c.email) }));
}
