// "Needs you" for admins: the first thing on the admin app's Today (board: AdminToday). One card per
// thing to decide, with what its actions need, so most are handled right on the card. Snoozed
// cards ("Later") are left out for the admin who snoozed them. The snack order and devices are
// added by the page from data it already has.
import { mayExist } from "./calendar";
import { dayRange, dayShort, excerpt, firstName, rupees, shortName, type NeedKind } from "./admin-today";
import { ME_TOO } from "./feedback";
import { FIX_REASONS } from "./fixes";
import { LEAVE_LABELS, needsApproval } from "./leave";
import { feedNotices } from "./notices";
import { picOf } from "./pictures";
import { popsUp } from "./publish";
import { store } from "./store";
import { todayIST } from "./time";
import type { SnoozeRow } from "./types";

export type NeedAct =
  | { type: "speak"; id: string; status: "open" | "in_progress" }
  | { type: "leave"; id: string; first: string }
  | { type: "fix"; id: string; first: string }
  | { type: "reported"; id: string; author: string }
  | { type: "feedback"; id: string }
  | { type: "wifi"; ids: string[]; names: string };
export type NeedsYou = { id: string; kind: NeedKind; title: string; sub: string; href: string; urgent: boolean; since: string | null; act?: NeedAct };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const MODE: Record<string, string> = { office: "Office", remote: "Remote" };
// Feedback with this many Me too and still Open is worth a look.
export const FEEDBACK_ME_TOO = 3;

// snoozes: the admin's snoozes, when the caller has already asked for them.
export async function needsYou(actorEmail = "", now = Date.now(),
  snoozes: Promise<SnoozeRow[]> = actorEmail ? store.listSnoozes(actorEmail, new Date(now).toISOString()) : Promise.resolve([])): Promise<NeedsYou[]> {
  const today = todayIST();
  const [grievances, wifi, reports, notices, everyone, announcements, invites, tokens, pendingAway, fixes, claims, suggestions, snoozed] = await Promise.all([
    store.listGrievances(), store.listWifi(200), store.countNoticeReports(), feedNotices(500), store.listEmployees(), store.listAnnouncements(50), store.listEventInvites(), store.listCalendarTokens(), store.listPendingAway(),
    store.listFixRequests({ status: "pending" }), store.listClaims(null), store.listNotices(500, { kinds: ["suggestion"] }),
    snoozes,
  ]);
  const employees = everyone.filter((e) => !e.leftOn);
  const nameOf = (email: string | null | undefined) => everyone.find((e) => e.email === email)?.name || (email ?? "").split("@")[0] || "Someone";
  const items: NeedsYou[] = [];

  // Speak up: each urgent message, open or in progress, can be moved on right here; the rest are
  // one card. Never the sender's name.
  for (const g of grievances.filter((g) => g.urgent && (g.status === "open" || g.status === "in_progress"))) {
    const status = g.status === "in_progress" ? "in_progress" : "open";
    items.push({ id: `speak:${g.id}`, kind: "speak", urgent: true, href: `/admin/speak-up?id=${encodeURIComponent(g.id)}`, since: g.createdAt,
      title: status === "open" ? "Urgent Speak up message" : "Urgent Speak up message · In progress",
      sub: `${g.topic || "Something else"} · “${excerpt(g.body)}”`, act: { type: "speak", id: g.id, status } });
  }
  const open = grievances.filter((g) => g.status === "open" && !g.urgent);
  if (open.length) items.push({ id: "speak-new", kind: "speak", urgent: false, href: "/admin/speak-up", since: open.map((g) => g.createdAt).sort()[0], title: plural(open.length, "new Speak up message", "new Speak up messages"), sub: "" });

  // Leave asked for in the app, one card each.
  for (const r of pendingAway.filter(needsApproval)) {
    const name = nameOf(r.email);
    const what = r.type === "wfh" ? "Work from home" : `${r.leaveType ? `${LEAVE_LABELS[r.leaveType]} leave` : "Leave"}`;
    const days = r.halfDay ? "Half day" : plural(r.days, "day", "days");
    items.push({ id: `leave:${r.id}`, kind: "leave", urgent: false, href: "/admin/review?q=leave&from=today", since: r.createdAt,
      title: `${shortName(name)} · ${what} · ${dayRange(r.startDate, r.endDate)}`, sub: r.reason.trim() ? `${days} · “${excerpt(r.reason, 70)}”` : days,
      act: { type: "leave", id: r.id, first: firstName(name) } });
  }
  // Members' requests to fix a past day, one card each.
  for (const f of fixes) {
    const name = nameOf(f.email);
    items.push({ id: `fix:${f.id}`, kind: "fix", urgent: false, href: "/admin/review?q=fix&from=today", since: f.createdAt,
      title: `${shortName(name)} asked to fix ${dayShort(f.date)}`, sub: `${f.from ? MODE[f.from] : "Not marked"} → ${MODE[f.to]} · “${FIX_REASONS[f.reason]}”`,
      act: { type: "fix", id: f.id, first: firstName(name) } });
  }
  // Claims waiting for a decision; your own are another admin's to decide.
  const toDecide = claims.filter((c) => c.status === "submitted" && c.email.toLowerCase() !== actorEmail.toLowerCase()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (toDecide.length) {
    const oldest = toDecide[0];
    items.push({ id: "claims", kind: "claims", urgent: false, href: "/admin/claims", since: oldest.createdAt,
      title: `${plural(toDecide.length, "claim", "claims")} to review · ${rupees(toDecide.reduce((s, c) => s + c.amountPaise, 0))}`,
      sub: `Oldest: ${shortName(nameOf(oldest.email))} ${rupees(oldest.amountPaise)} · ${oldest.category}` });
  }
  // Reported Feed posts, one card each; never who reported them.
  for (const n of notices.filter((n) => reports[n.id])) {
    const author = n.anonymous ? "Anonymous" : shortName(n.authorName || "Someone");
    const kind = n.kind === "quote" ? "Quote" : n.kind === "poll" ? "Poll" : n.kind === "kudos" ? "Kudos" : "Post";
    items.push({ id: `reported:${n.id}`, kind: "reported", urgent: false, href: "/admin/speak-up", since: n.createdAt,
      title: `Reported Feed post · ${plural(reports[n.id], "report", "reports")}`, sub: `${kind} by ${author} · “${excerpt(n.title || n.body, 70)}”`,
      act: { type: "reported", id: n.id, author: n.anonymous ? "The author" : firstName(n.authorName || "The author") } });
  }
  // Announcements not yet seen by everyone (still showing as a dialog): see them in Publish.
  // Only important ones are read (acknowledged); a Feed-only post has nothing to chase.
  const recent = announcements.filter((a) => popsUp(a, today, now));
  const seen = await store.countAnnouncementAcks(recent.map((a) => a.id));
  for (const a of recent) {
    const n = seen[a.id] ?? 0;
    if (n < employees.length) items.push({ id: `ann:${a.id}`, kind: "announcement", urgent: false, href: `/admin/publish?open=${encodeURIComponent(a.id)}`, since: a.createdAt,
      title: `“${a.title}” · seen by ${n} of ${employees.length}`, sub: `${plural(employees.length - n, "person hasn’t", "people haven’t")} opened it` });
  }
  // Open Feedback that several people back.
  const reactions = await store.listNoticeReactions(suggestions.map((s) => s.id));
  for (const f of suggestions.filter((f) => (f.status ?? "open") === "open")) {
    const meToo = reactions.filter((r) => r.noticeId === f.id && r.emoji === ME_TOO).length;
    if (meToo < FEEDBACK_ME_TOO) continue;
    items.push({ id: `feedback:${f.id}`, kind: "feedback", urgent: false, href: "/admin/feedback", since: f.createdAt,
      title: `Feedback: “${excerpt(f.body, 60)}” · ${meToo} me too`, sub: `${f.anonymous ? "Anonymous" : shortName(f.authorName || "Someone")} · ${f.category ?? "Other"} · still Open`,
      act: { type: "feedback", id: f.id } });
  }
  // Google invites that need a hand: didn't go out, aren't up to date, a cancel that didn't reach
  // Google (guests still have it), or an organizer who has gone.
  const connected = new Set(tokens.map((t) => t.email));
  const stranded = new Map<string, number>();
  for (const invite of invites) {
    const event = await store.getEvent(invite.eventId);
    if (!event || Date.parse(event.startsAt) <= Date.now()) continue;
    const href = "/admin/publish?tab=events";
    if (invite.state === "sent") {
      if (!event.cancelledAt && !connected.has(invite.owner)) stranded.set(invite.owner, (stranded.get(invite.owner) ?? 0) + 1);
      continue;
    }
    if (invite.state === "failed" && invite.error === "retry:dead" && !connected.has(invite.owner)) {
      stranded.set(invite.owner, (stranded.get(invite.owner) ?? 0) + 1);
    }
    const what = event.cancelledAt ? (mayExist(invite) ? "Cancel didn't reach Google" : null)
      : invite.state === "orphaned" ? "Google invite can't be changed"
      : mayExist(invite) ? "Google invite isn't up to date" : "Google invite didn't go out";
    if (what) items.push({ id: `invite:${event.id}`, kind: "invite", urgent: false, href, since: null, title: `${what} · ${event.title}`, sub: "" });
  }
  // A connection Google ended (password change, revoked): that admin's invites can't follow edits.
  for (const owner of stranded.keys()) {
    const name = everyone.find((e) => e.email === owner)?.name || owner;
    items.push({ id: `reconnect:${owner}`, kind: "invite", urgent: false, href: "/admin/publish?tab=events", since: null, title: `Reconnect Google Calendar · ${name}'s invites can't be updated`, sub: "" });
  }
  // New Wi-Fi reports stay here until an admin acknowledges or fixes them, not just on the day.
  // One card per office area.
  const byArea = new Map<string, typeof wifi>();
  for (const w of wifi.filter((w) => w.status === "new")) byArea.set(w.area || "Office", [...(byArea.get(w.area || "Office") ?? []), w]);
  for (const [area, rows] of byArea) {
    const sorted = [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const who = sorted.slice(0, 3).map((w) => `${shortName(nameOf(w.email))}${w.downMbps != null ? ` ${Math.round(w.downMbps)} Mbps` : ""}`).join(", ");
    const names = [...new Set(sorted.map((w) => firstName(nameOf(w.email))))].join(" and ");
    items.push({ id: `wifi:${area.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, kind: "wifi", urgent: false, href: "/admin/wifi", since: sorted[0].createdAt,
      title: `${plural(rows.length, "slow Wi-Fi report", "slow Wi-Fi reports")} · ${area}`, sub: `${who}${sorted.length > 3 ? ` +${sorted.length - 3}` : ""}`,
      act: { type: "wifi", ids: sorted.map((w) => w.id), names } });
  }
  const hidden = new Set(snoozed.map((z) => z.itemId));
  return items.filter((i) => !hidden.has(i.id));
}

// The badge on "Speak up" in the member app's admin sub-navigation.
export async function openReports() {
  return (await store.listGrievances()).filter((g) => g.status === "open").length;
}

// Shell props for a signed-in member: the Admin app button shows when role is admin.
export async function shellProps(actor: { name: string; email: string; role: "admin" | "member"; pic?: string | null }) {
  return { name: actor.name || actor.email, isAdmin: actor.role === "admin", pic: picOf(actor) };
}
