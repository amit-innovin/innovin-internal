import type { DeviceFileRow, DeviceLogAction, DeviceLogRow, DeviceRow, DeviceStatus } from "./types";

// Device custody rules. A company device has one accountable owner (who must accept) and a
// sign-out log; whoever signed it out last and hasn't returned it has it now. Personal devices
// (BYOD) are just registered by their owner.

export const DEVICE_STATUSES: DeviceStatus[] = ["ok", "damaged", "lost", "retired"];
export const OVERDUE_HOURS = 24;
export const REQUIRED_DEVICE_PHOTOS = 4;
export const MAX_DEVICE_PHOTO_BYTES = 5 * 1024 * 1024;
export const ALLOWED_DEVICE_PHOTO_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

export type Holder = { email: string; since: string };
export type DevicePhotoView = { id: string; url: string; name: string };
export type DeviceLogView = { id: string; name: string; action: DeviceLogAction; note: string; at: string; photos: DevicePhotoView[] };

// `log` is this device's entries, newest first.
export function holderOf(log: DeviceLogRow[]): Holder | null {
  const last = log.find((l) => l.action === "taken" || l.action === "returned");
  return last?.action === "taken" ? { email: last.email, since: last.at } : null;
}

export const isOverdue = (holder: Holder | null, now: number) => !!holder && now - Date.parse(holder.since) > OVERDUE_HOURS * 3_600_000;

// Lost or retired devices can't be signed out; a damaged one still can (it may still be usable).
export const canTake = (d: DeviceRow) => d.kind === "company" && (d.status === "ok" || d.status === "damaged");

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
    list.push({ id: f.id, url: `/api/devices/file?id=${encodeURIComponent(f.id)}`, name: f.name });
    map.set(f.logId, list);
  }
  return map;
}

export function deviceLogViews(log: DeviceLogRow[], photosByLog: Map<string, DevicePhotoView[]>, nameOf: (email: string) => string, limit = 30): DeviceLogView[] {
  return log.slice(0, limit).map((l) => ({
    id: l.id,
    name: nameOf(l.email),
    action: l.action,
    note: l.note,
    at: l.at,
    photos: photosByLog.get(l.id) ?? [],
  }));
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
      // The holder returns it; the accountable owner can check it back in too.
      canReturn: !!h && (holder || (owner && d.ownerAccepted)),
    },
    log: deviceLogViews(log, photosByLog, nameOf),
  };
}

// Groups a newest-first log by device.
export function logByDevice(log: DeviceLogRow[]): Map<string, DeviceLogRow[]> {
  const map = new Map<string, DeviceLogRow[]>();
  for (const l of log) map.set(l.deviceId, [...(map.get(l.deviceId) ?? []), l]);
  return map;
}
