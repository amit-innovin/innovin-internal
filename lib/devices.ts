import type { DeviceLogRow, DeviceRow, DeviceStatus } from "./types";

// Device custody rules. A company device has one accountable owner (who must accept) and a
// sign-out log; whoever signed it out last and hasn't returned it has it now. Personal devices
// (BYOD) are just registered by their owner.

export const DEVICE_STATUSES: DeviceStatus[] = ["ok", "damaged", "lost", "retired"];
export const OVERDUE_HOURS = 24;

export type Holder = { email: string; since: string };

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
};

export function deviceView(d: DeviceRow, log: DeviceLogRow[], viewer: string, nameOf: (email: string) => string, now: number): DeviceView {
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
  };
}

// Groups a newest-first log by device.
export function logByDevice(log: DeviceLogRow[]): Map<string, DeviceLogRow[]> {
  const map = new Map<string, DeviceLogRow[]>();
  for (const l of log) map.set(l.deviceId, [...(map.get(l.deviceId) ?? []), l]);
  return map;
}
