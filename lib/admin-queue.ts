// "Needs you" for admins: the first thing on the admin app's Today (prototype: docs/design/m3/M3AdminApp.dc.html).
// Leave approvals are deliberately absent — Zoho People decides leave. People behind on their
// office days and the snack order are added by the page from data it already has.
import { mayExist } from "./calendar";
import { FIX_REASONS } from "./fixes";
import { needsApproval } from "./leave";
import { feedNotices } from "./notices";
import { store } from "./store";
import { todayIST } from "./time";

export type NeedsYou = { id: string; kind: "speak" | "reported" | "leave" | "announcement" | "wifi" | "invite" | "fix"; title: string; sub: string; href: string; urgent: boolean; fix?: { requestId: string; first: string } };

const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);
const dayLabel = (date: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${date}T00:00:00Z`)).replace(",", "");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function needsYou(): Promise<NeedsYou[]> {
  const today = todayIST();
  const [grievances, wifi, reports, notices, everyone, announcements, invites, tokens, pendingAway, fixes] = await Promise.all([
    store.listGrievances(), store.listWifi(100), store.countNoticeReports(), feedNotices(500), store.listEmployees(), store.listAnnouncements(50), store.listEventInvites(), store.listCalendarTokens(), store.listPendingAway(), store.listFixRequests({ status: "pending" }),
  ]);
  const employees = everyone.filter((e) => !e.leftOn);
  const items: NeedsYou[] = [];
  const open = grievances.filter((g) => g.status === "open");
  if (open.length) items.push({ id: "speak", kind: "speak", urgent: open.some((g) => g.urgent), href: "/admin/speak-up", title: plural(open.length, "new Speak up message", "new Speak up messages"), sub: "" });
  const leaves = pendingAway.filter(needsApproval);
  if (leaves.length) items.push({ id: "leaves", kind: "leave", urgent: false, href: "/admin/people?tab=leaves", title: plural(leaves.length, "leave request waiting approval", "leave requests waiting approval"), sub: "" });
  // People asking an admin to fix a past day; acted on in place (Approve fix / Decline).
  const modeLabel = { office: "Office", remote: "Remote" } as const;
  for (const f of fixes) {
    const name = everyone.find((e) => e.email === f.email)?.name || f.email.split("@")[0];
    items.push({
      id: `fix-${f.id}`, kind: "fix", urgent: false, href: "/admin/people",
      title: `${name} asked to fix ${dayLabel(f.date)}`,
      sub: `${f.from ? modeLabel[f.from] : "Not marked"} → ${modeLabel[f.to]} · “${FIX_REASONS[f.reason]}”`,
      fix: { requestId: f.id, first: name.split(/\s+/)[0] },
    });
  }
  // Reported Feed posts waiting for a look.
  const activeNoticeIds = new Set(notices.map((n) => n.id));
  const reported = Object.keys(reports).filter((id) => activeNoticeIds.has(id)).length;
  if (reported) items.push({ id: "reported", kind: "reported", urgent: false, href: "/admin/speak-up", title: plural(reported, "reported Feed post", "reported Feed posts"), sub: "" });
  // Announcements not yet seen by everyone (still showing as a dialog).
  const recent = announcements.filter((a) => (a.pinnedUntil ? a.pinnedUntil >= today : Date.now() - Date.parse(a.createdAt) < 14 * 86_400_000));
  const seen = await store.countAnnouncementAcks(recent.map((a) => a.id));
  for (const a of recent) {
    const n = seen[a.id] ?? 0;
    if (n < employees.length) items.push({ id: `ann-${a.id}`, kind: "announcement", urgent: false, href: "/admin/publish", title: `${a.title} · seen by ${n} of ${employees.length}`, sub: "" });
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
    if (what) items.push({ id: `invite-${event.id}`, kind: "invite", urgent: false, href, title: `${what} · ${event.title}`, sub: "" });
  }
  // A connection Google ended (password change, revoked): that admin's invites can't follow edits.
  for (const owner of stranded.keys()) {
    const name = everyone.find((e) => e.email === owner)?.name || owner;
    items.push({ id: `reconnect-${owner}`, kind: "invite", urgent: false, href: "/admin/publish?tab=events", title: `Reconnect Google Calendar · ${name}'s invites can't be updated`, sub: "" });
  }
  const poor = wifi.filter((w) => w.quality === "poor" && istDay(w.createdAt) === today);
  if (poor.length) items.push({ id: "wifi", kind: "wifi", urgent: false, href: "/admin/wifi", title: `${plural(poor.length, "slow Wi-Fi report", "slow Wi-Fi reports")} today`, sub: "" });
  return items;
}

// The badge on "Speak up" in the member app's admin sub-navigation.
export async function openReports() {
  return (await store.listGrievances()).filter((g) => g.status === "open").length;
}

// Shell props for a signed-in member: the Admin app button shows when role is admin.
export async function shellProps(actor: { name: string; email: string; role: "admin" | "member" }) {
  return { name: actor.name || actor.email, isAdmin: actor.role === "admin" };
}
