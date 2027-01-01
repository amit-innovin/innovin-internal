"use client";
// Admin Today's Needs you, shared with the ⌘K palette so both list and do the same things: each
// card's held action (request, message, caches it refreshes) and the cards built on the page
// (today's snack order, devices out too long).
import { firstName, shortDeals, type NeedKind } from "@/lib/admin-today";
import type { NeedsYou } from "@/lib/admin-queue";
import type { HeldRequest } from "@/lib/held";
import type { AdminDevices, Snacks } from "@/lib/queries";
import { ampm } from "@/lib/office";
import { dayLabel, timeAMPM } from "./ui";

export const ICON: Record<NeedKind, [string, string]> = {
  speak: ["💬", "#24222F"], leave: ["🌴", "#EBDCFF"], fix: ["🗓️", "#FFDDB0"], claims: ["🧾", "#CDEBD6"], reported: ["🚩", "#FFDAD6"],
  snack: ["🥟", "#FFF1C2"], device: ["📱", "#CAE6FF"], announcement: ["📣", "#CAE6FF"], feedback: ["👍", "#CDEBD6"], wifi: ["📶", "#CAE6FF"], invite: ["📅", "#FFDAD6"],
};

// A card's action. Everything except Later and Remove post is held 5 s with Undo.
export type Op =
  | { op: "speak"; card: string; id: string; status: "in_progress" | "resolved" }
  | { op: "leave"; card: string; id: string; approve: boolean; note: string; first: string }
  | { op: "fix"; card: string; id: string; approve: boolean; note: string; first: string }
  | { op: "keep"; card: string; id: string }
  | { op: "extend"; card: string }
  | { op: "ordered"; card: string }
  | { op: "remind"; card: string; id: string; first: string }
  | { op: "planned"; card: string; id: string }
  | { op: "wifi"; card: string; ids: string[]; fixed: boolean; names: string }
  | { op: "nudge"; card: string; email?: string; first?: string; n?: number };

export function request(o: Op): HeldRequest {
  switch (o.op) {
    case "speak": return { url: "/api/grievances", method: "PATCH", json: { id: o.id, status: o.status } };
    case "leave": return { url: "/api/away", method: "PATCH", json: o.approve ? { id: o.id, status: "approved" } : { id: o.id, status: "rejected", note: o.note } };
    case "fix": return { url: "/api/admin/fixes", method: "POST", json: { id: o.id, action: o.approve ? "approve" : "decline", note: o.note } };
    case "keep": return { url: "/api/admin/reported", method: "DELETE", json: { id: o.id } };
    case "extend": return { url: "/api/admin/snack-times", method: "POST", json: { minutes: 30 } };
    case "ordered": return { url: "/api/snacks", method: "PATCH", json: { action: "order-placed" } };
    case "remind": return { url: "/api/admin/devices", method: "POST", json: { action: "remind", id: o.id, what: "return" } };
    case "planned": return { url: "/api/feedback", method: "PATCH", json: { id: o.id, status: "planned" } };
    case "wifi": return { url: "/api/admin/wifi", method: "PATCH", json: { ids: o.ids, status: o.fixed ? "fixed" : "ack" } };
    case "nudge": return { url: "/api/admin/nudge-checkin", method: "POST", json: o.email ? { email: o.email } : {} };
  }
}
export function message(o: Op): string {
  switch (o.op) {
    case "speak": return o.status === "in_progress" ? "Status set to In progress. The sender sees it when this closes." : "Status set to Resolved. The sender sees it when this closes.";
    case "leave": return o.approve ? `Approving ${o.first}’s leave…` : o.note ? `Rejecting ${o.first}’s leave with your reason…` : `Rejecting ${o.first}’s leave…`;
    case "fix": return o.approve ? `Approving ${o.first}’s fix…` : `Declining ${o.first}’s fix with your note…`;
    case "keep": return "Keeping the post · its reports are cleared";
    case "extend": return "Extending the order by 30 min…";
    case "ordered": return "Marking ordered · group deals settle…";
    case "remind": return `Reminding ${o.first} to return it…`;
    case "planned": return "Marking Planned · the author and everyone who backed it see it";
    case "wifi": return o.fixed ? `Marking fixed… ${o.names} see${o.names.includes(" and ") ? "" : "s"} Fixed` : `Acknowledging… ${o.names} see${o.names.includes(" and ") ? "" : "s"} Acknowledged`;
    case "nudge": return o.email ? `Nudging ${o.first} to mark attendance…` : `Nudging ${o.n} ${o.n === 1 ? "person" : "people"}…`;
  }
}
// Caches each action changes, refreshed once it has gone through.
export const ALSO: Partial<Record<Op["op"], string[][]>> = {
  speak: [["admin", "grievances"]], leave: [["admin", "review"], ["admin", "team"]], fix: [["admin", "review"], ["admin", "team"]],
  keep: [["admin", "reported"]], extend: [["snacks"]], ordered: [["snacks"]], remind: [["admin", "devices"]], planned: [["feedback"]], wifi: [["admin", "wifi"]], nudge: [["notifications"]],
};

// A card the page shows: the server's, or one built here (snack order, devices).
export type Card = NeedsYou & { local?: { snack?: "deal" | "order"; device?: { id: string; first: string; reminded: boolean } } };

export function pageCards(snacks: Snacks | undefined, devices: AdminDevices | undefined): Card[] {
  const cards: Card[] = [];
  if (snacks && snacks.shelf.some((x) => !x.offToday) && !snacks.today.ordered) {
    const picks = (snacks.today.picks ?? []).reduce((n, p) => n + p.count, 0);
    if (snacks.today.open) {
      for (const d of shortDeals(snacks.shelf)) {
        cards.push({ id: `deal:${d.id}`, kind: "snack", urgent: false, href: "/admin/office?tab=shelf", since: null,
          title: `${d.name} needs ${d.missing} more ${d.missing === 1 ? "pick" : "picks"} by ${ampm(snacks.today.orderAt)}`,
          sub: `Group deal · ${d.joined ?? 0} of ${d.min} · ${picks} ${picks === 1 ? "pick" : "picks"} in total`, local: { snack: "deal" } });
      }
    } else {
      cards.push({ id: "order", kind: "snack", urgent: true, href: "/admin/office?tab=shelf", since: null,
        title: `Place today’s snack order · ${picks} ${picks === 1 ? "pick" : "picks"}`, sub: `Picks closed at ${ampm(snacks.today.orderAt)}`, local: { snack: "order" } });
    }
  }
  for (const d of devices?.devices ?? []) {
    if (d.kind !== "company" || d.status === "retired") continue;
    if (d.holder?.overdue) {
      cards.push({ id: `device:${d.id}`, kind: "device", urgent: false, href: "/admin/devices", since: d.holder.since,
        title: `${d.name} out over a day · with ${d.holder.name}`, sub: `Taken ${dayLabel(d.holder.since.slice(0, 10))} ${timeAMPM(d.holder.since)}`,
        local: { device: { id: d.id, first: firstName(d.holder.name), reminded: d.remindedToday.return } } });
    }
    if (d.status === "damaged" || d.status === "lost") {
      cards.push({ id: `device-st:${d.id}`, kind: "device", urgent: d.status === "lost", href: "/admin/devices", since: null,
        title: `${d.name} ${d.status === "lost" ? "marked lost" : "reported damaged"}`, sub: d.note || "" });
    }
  }
  return cards;
}

