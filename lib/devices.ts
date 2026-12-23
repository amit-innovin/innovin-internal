import type { DeviceFileRow, DeviceLogAction, DeviceLogRow, DeviceRow, DeviceStatus } from "./types";

// Device custody rules. A company device has one accountable owner (who must accept) and a
// sign-out log; whoever signed it out last and hasn't returned it has it now. Personal devices
// (BYOD) are just registered by their owner.

export const DEVICE_STATUSES: DeviceStatus[] = ["ok", "damaged", "lost", "retired"];
export const OVERDUE_HOURS = 24;
export const REQUIRED_DEVICE_PHOTOS = 4;
export const MAX_DEVICE_PHOTO_BYTES = 5 * 1024 * 1024;
export const ALLOWED_DEVICE_PHOTO_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
// The four condition photos, in order (boards DevicesPhone/DevicesDesktop). Each is saved under
// its slot's name, so a viewer can line up one angle over time.
export const SLOTS = ["Front", "Back", "Screen / sides", "Extra"] as const;
export type RemindKind = "return" | "accept";

export type Holder = { email: string; since: string };
export type DevicePhotoView = { id: string; url: string; name: string; slot: number | null };
export type DeviceLogView = { id: string; name: string; action: DeviceLogAction; note: string; at: string; from: string | null; photos: DevicePhotoView[] };

// `log` is this device's entries, newest first.
export function holderOf(log: DeviceLogRow[]): Holder | null {
  const last = log.find((l) => l.action === "taken" || l.action === "returned");
  return last?.action === "taken" ? { email: last.email, since: last.at } : null;
}

export const isOverdue = (holder: Holder | null, now: number) => !!holder && now - Date.parse(holder.since) > OVERDUE_HOURS * 3_600_000;

// Lost or retired devices can't be signed out; a damaged one still can (it may still be usable).
export const canTake = (d: DeviceRow) => d.kind === "company" && (d.status === "ok" || d.status === "damaged");

// The slot a photo was saved under ("Front" → 0), or null for photos saved before slots had names.
export function slotOf(name: string): number | null {
  const base = name.replace(/\.[a-z0-9]+$/i, "").trim().toLowerCase();
  const i = SLOTS.findIndex((s) => s.toLowerCase() === base);
  return i < 0 ? null : i;
}
// The file name a slot's photo is saved under: its label, so slotOf reads it back.
export const slotFileName = (i: number) => `${SLOTS[i]}.jpg`;

// Who had it before this "taken" entry (a handover), from the log itself (newest first).
export function handoverFrom(log: DeviceLogRow[], takenId: string): string | null {
  const i = log.findIndex((l) => l.id === takenId);
  if (i < 0 || log[i].action !== "taken") return null;
  const before = holderOf(log.slice(i + 1));
  return before && before.email.toLowerCase() !== log[i].email.toLowerCase() ? before.email : null;
}

const istDay = (iso: string | number) => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
// The last reminder of this kind sent today (IST), if any. Reminders go out once a day.
export function remindedToday(log: DeviceLogRow[], kind: RemindKind, now: number): string | null {
  const today = istDay(now);
  const r = log.find((l) => l.action === "reminded" && l.note === kind);
  return r && istDay(r.at) === today ? r.at : null;
}
// The latest reminder of this kind, if it's still current: sent after the person took it (return)
// or after they were made owner (accept). Drives the bell.
export function openReminder(log: DeviceLogRow[], kind: RemindKind): string | null {
  for (const l of log) {
    if (kind === "return" && (l.action === "taken" || l.action === "returned")) return null;
    if (kind === "accept" && (l.action === "owner-set" || l.action === "owner-accepted")) return null;
    if (l.action === "reminded" && l.note === kind) return l.at;
  }
  return null;
}

export type DeviceView = {
  id: string; kind: DeviceRow["kind"]; name: string; model: string; team: string; status: DeviceStatus; note: string;
  owner: { email: string; name: string; accepted: boolean } | null;
  holder: { email: string; name: string; since: string; overdue: boolean } | null;
  me: { owner: boolean; holder: boolean; mustAccept: boolean; canTake: boolean; canReturn: boolean };
  log: DeviceLogView[];
};

export function filesByLog(files: DeviceFileRow[]): Map<string, DevicePhotoView[]> {
  const map = new Map<string, DevicePhotoView[]>();
  for (const f of files) {
    const list = map.get(f.logId) ?? [];
    list.push({ id: f.id, url: `/api/devices/file?id=${encodeURIComponent(f.id)}`, name: f.name, slot: slotOf(f.name) });
    map.set(f.logId, list);
  }
  // Named slots in slot order; older unnamed photos keep their saved order after them.
  for (const list of map.values()) list.sort((a, b) => (a.slot ?? 9) - (b.slot ?? 9));
  return map;
}

// The history people see: reminders are an admin's tool, not part of a device's story.
export function deviceLogViews(log: DeviceLogRow[], photosByLog: Map<string, DevicePhotoView[]>, nameOf: (email: string) => string, limit = 30): DeviceLogView[] {
  return log.filter((l) => l.action !== "reminded").slice(0, limit).map((l) => {
    const from = l.action === "taken" ? handoverFrom(log, l.id) : null;
    return {
      id: l.id,
      name: nameOf(l.email),
      action: l.action,
      // Takes written before handovers were worked out from the log carried "From <email>".
      note: l.action === "taken" ? l.note.replace(/^From \S+@\S+( · )?/, "") : l.note,
      at: l.at,
      from: from ? nameOf(from) : null,
      photos: photosByLog.get(l.id) ?? [],
    };
  });
}

export function deviceView(
  d: DeviceRow,
  log: DeviceLogRow[],
  viewer: string,
  nameOf: (email: string) => string,
  now: number,
  photosByLog: Map<string, DevicePhotoView[]> = new Map(),
): DeviceView {
  const h = holderOf(log);
  const v = viewer.toLowerCase();
  const owner = d.ownerEmail?.toLowerCase() === v;
  const holder = h?.email.toLowerCase() === v;
  return {
    id: d.id, kind: d.kind, name: d.name, model: d.model, team: d.team, status: d.status, note: d.note,
    owner: d.ownerEmail ? { email: d.ownerEmail, name: nameOf(d.ownerEmail), accepted: d.ownerAccepted } : null,
    holder: h ? { email: h.email, name: nameOf(h.email), since: h.since, overdue: isOverdue(h, now) } : null,
    me: {
      owner, holder,
      mustAccept: owner && !d.ownerAccepted,
      canTake: canTake(d) && !holder,
      // Only the person who has it returns it (as on the boards); an admin can check it in.
      canReturn: holder,
    },
    log: deviceLogViews(log, photosByLog, nameOf),
  };
}

// Groups a newest-first log by device.
export function logByDevice(log: DeviceLogRow[]): Map<string, DeviceLogRow[]> {
  const map = new Map<string, DeviceLogRow[]>();
  for (const l of log) {
    const list = map.get(l.deviceId);
    if (list) list.push(l); else map.set(l.deviceId, [l]);
  }
  return map;
}

// The list filters on the boards. Members: all / free / out / mine. Admins also get overdue and
// "needs attention" (damaged or lost, or a company device nobody is accountable for yet).
export type DeviceShow = "all" | "free" | "out" | "mine" | "overdue" | "attn";
type Listed = Pick<DeviceView, "kind" | "status" | "owner" | "holder" | "me">;
export const needsAttention = (d: Listed) =>
  d.status === "damaged" || d.status === "lost" || (d.kind === "company" && (!d.owner || !d.owner.accepted));
export function inShow(d: Listed, show: DeviceShow): boolean {
  switch (show) {
    case "free": return d.kind === "company" && !d.holder && (d.status === "ok" || d.status === "damaged");
    case "out": return !!d.holder && !d.me.holder;
    case "mine": return d.me.holder || d.me.owner;
    case "overdue": return !!d.holder?.overdue;
    case "attn": return needsAttention(d);
    default: return true;
  }
}
// Search across what a row shows: name, model, team, serial, owner and who has it.
export function matches(d: Pick<DeviceView, "name" | "model" | "team" | "owner" | "holder"> & { serial?: string }, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [d.name, d.model, d.team, d.serial ?? "", d.owner?.name ?? "", d.owner?.email ?? "", d.holder?.name ?? "", d.holder?.email ?? ""].join(" ").toLowerCase().includes(t);
}
// Devices out for over a day come first; otherwise the stored order (by name) stays.
export const overdueFirst = <T extends Pick<DeviceView, "holder">>(list: T[]) =>
  list.map((d, i) => [d, i] as const).sort(([a, i], [b, j]) => Number(!!b.holder?.overdue) - Number(!!a.holder?.overdue) || i - j).map(([d]) => d);
