"use client";
import type { DeviceLogView, DeviceView } from "@/lib/devices";

// Bits shared by Devices (member) and Admin › Devices: the device's tile, where it is, its tag,
// and how a history line reads. Words follow the DevicesPhone/DevicesDesktop/AdminDevices boards.

const IST = "Asia/Kolkata";
const day = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);
const time = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const date = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short" }).format(new Date(iso));

// "9:52 am" today, "yesterday, 4:10 pm", else "7 Dec, 6:02 pm".
export function since(iso: string) {
  const today = day(new Date().toISOString());
  const yesterday = day(new Date(Date.now() - 86_400_000).toISOString());
  const d = day(iso);
  return d === today ? time(iso) : d === yesterday ? `yesterday, ${time(iso)}` : `${date(iso)}, ${time(iso)}`;
}
// History times: "Today, 9:52 am", "Yesterday, 4:10 pm", "7 Dec, 6:02 pm".
export function logTime(iso: string) {
  const s = since(iso);
  return s.includes(",") ? s[0].toUpperCase() + s.slice(1) : `Today, ${s}`;
}
export const dayOnly = (iso: string) => date(iso);
// "19 h", "2 days": how long it's been out.
export function age(iso: string, now = Date.now()) {
  const h = Math.max(0, Math.floor((now - Date.parse(iso)) / 3_600_000));
  return h < 1 ? "under an hour" : h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`;
}
export const first = (name: string) => name.trim().split(/\s+/)[0];

// The tile: an emoji for the kind of device and a soft colour of its own.
const TONES = ["#CAE6FF", "#CDEBD6", "#EBDCFF", "#FFDDB0", "#FFD9E2", "#D3E5F5"];
export function iconOf(d: { id: string; name: string; model: string }) {
  const t = `${d.name} ${d.model}`.toLowerCase();
  const icon = /ipad|tablet|tab\b/.test(t) ? "📲" : /mac|book|laptop|thinkpad|notebook|pc\b/.test(t) ? "💻" : /camera|sony|canon|gopro|zv-/.test(t) ? "📷"
    : /router|wifi|wi-fi|4g|5g|hotspot|jiofi/.test(t) ? "📶" : /watch/.test(t) ? "⌚" : "📱";
  let h = 0;
  for (const c of d.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { icon, bg: TONES[h % TONES.length] };
}
export function DeviceTile({ d, size = 44 }: { d: { id: string; name: string; model: string; kind?: string }; size?: number }) {
  const { icon, bg } = iconOf(d);
  return <span className="dv-tile" aria-hidden="true" style={{ width: size, height: size, borderRadius: size * 0.32, fontSize: size * 0.5, background: d.kind === "personal" ? "#EBEEF4" : bg }}>{icon}</span>;
}

// Where it is, as a row's second line: who has it (amber when out over a day) or that it's free.
export function whereLine(d: DeviceView, opts: { team?: boolean } = {}) {
  if (d.holder) {
    const who = d.me.holder ? "With you" : `With ${d.holder.name}`;
    return { text: `${who} since ${since(d.holder.since)}${d.holder.overdue ? " · over a day" : ""}`, tone: d.holder.overdue ? "late" : "out" } as const;
  }
  if (d.status === "lost" || d.status === "retired") return { text: `${d.status === "lost" ? "Lost" : "Retired"} · can't be signed out`, tone: "off" } as const;
  return { text: `Available${opts.team && d.team ? ` · ${d.team}` : ""}`, tone: "free" } as const;
}

// The row's tag. Members see Damaged / Lost and "Accept" on a device waiting for them; admins also
// see Retired, Not accepted and No owner.
export function tagOf(d: DeviceView, admin = false): { label: string; tone: string } | null {
  if (d.status === "damaged") return { label: "Damaged", tone: "bad" };
  if (d.status === "lost") return { label: "Lost", tone: "lost" };
  if (d.status === "retired") return admin ? { label: "Retired", tone: "off" } : null;
  if (!admin) return d.me.mustAccept ? { label: "Accept", tone: "ask" } : null;
  if (d.kind !== "company") return null;
  if (!d.owner) return { label: "No owner", tone: "off" };
  return d.owner.accepted ? null : { label: "Not accepted", tone: "ask" };
}
export const Tag = ({ t }: { t: { label: string; tone: string } | null }) => (t ? <span className="dv-tag" data-tone={t.tone}>{t.label}</span> : null);

export const STATUS_LABEL: Record<string, string> = { ok: "OK", damaged: "Damaged", lost: "Lost", retired: "Retired" };
// A status entry is stored as "damaged: cracked corner"; it reads "Damaged · cracked corner".
export function statusNote(note: string) {
  const m = /^(ok|damaged|lost|retired)(?::\s*([\s\S]*))?$/.exec(note.trim());
  return m ? `${STATUS_LABEL[m[1]]}${m[2] ? ` · ${m[2]}` : ""}` : note;
}

// How a history line reads.
export const ACTION_LABEL: Record<string, string> = {
  added: "Added", "owner-set": "Owner changed", "owner-accepted": "Owner accepted", taken: "Took it", returned: "Returned it", reported: "Reported a problem", status: "Status",
};
export function historyWhat(l: DeviceLogView) {
  switch (l.action) {
    case "taken": return `Taken by ${l.name}${l.from ? ` · from ${l.from}` : ""}`;
    case "returned": return `Returned by ${l.name}`;
    case "owner-accepted": return `Owner accepted: ${l.name}`;
    case "reported": return `Problem reported by ${l.name}`;
    case "owner-set": return l.note.startsWith("Owner removed") ? "Owner removed" : "Owner changed";
    case "status": return statusNote(l.note);
    case "added": return l.note || "Added";
    default: return ACTION_LABEL[l.action] ?? l.action;
  }
}
export const DOT: Record<string, string> = { taken: "#006493", returned: "#2E7D4F", "owner-accepted": "#65587B", reported: "#BA1A1A", status: "#8A4A00" };
