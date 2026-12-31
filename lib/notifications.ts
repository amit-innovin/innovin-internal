import { boardHref, eventHref, leaveHref } from "./journey";
import { addDays } from "./office-days";
import { popsUp } from "./publish";
import { accountRef } from "./submitter";
import { dayMode } from "./days";
import { fmtShortDate } from "./format";
import { LEAVE_LABELS } from "./leave";
import { inOfficeToday, snackTimes } from "./snack-times";
import { hiReplyTitle, hiTitle, INVITES } from "./hi";
import { currentRound } from "./snacks-rules";
import { store } from "./store";
import { todayIST } from "./time";
import { groupWishes, type WishGroup } from "./wishes";
import { picsByEmail } from "./pictures";
import { feedbackUpdates } from "./feedback";
import { holderOf, logByDevice, openReminder } from "./devices";

// "11:00", "3:30", "4 PM", as the app says times elsewhere.
const clock = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); const h12 = h % 12 || 12; return m === 0 && h >= 12 ? `${h12} PM` : `${h12}:${String(m).padStart(2, "0")}`; };
import type { DeviceLogRow, EventRow, GrievanceRow, PublishNudgeRow } from "./types";

// The notification feed is derived, not stored: there is no notifications table, just a read of
// what already happened plus a per-viewer "last seen" marker for the unread count. That keeps
// it honest — nothing can claim an event that didn't happen to a row somewhere.
//
// Grievance items are the exception in how they're scoped: the app holds no link from a
// grievance to a person, so they're resolved from the ids the browser itself supplies. That's
// also why they can never be pushed (see PushSubscriptionRow).

export type Notification = {
  id: string;
  kind: "announcement" | "event" | "away" | "fix" | "grievance" | "kudos" | "tea" | "hi" | "checkin" | "device" | "claim" | "wish" | "feedback" | "wifi";
  // Say hi invites you received: answer inline. yes/no once answered.
  hi?: { id: string; invite: boolean; reply: "yes" | "no" | null; from: string };
  // Birthday or anniversary wishes for you, grouped: read them right here (they're never on the Feed).
  wishes?: WishGroup["wishes"];
  title: string;
  body: string;
  at: string;
  href: string;
  // For the desktop pane (NotificationsDesktop): a longer line, a few facts, and what "Open" says.
  detail?: string;
  facts?: { k: string; v: string }[];
  go?: string;
  // The tea round, answered right here.
  // going: your answer so far (null: not yet), so an answered row stays and says so.
  tea?: { round: "am" | "pm"; at: string; going: boolean | null };
  // Wave back (to a wave or high five) or Say thanks (to kudos), sent as a Say hi. Only offered when
  // Say hi can reach them now: both turned it on and both are in the office today. sent: done today.
  reply?: { to: string; name: string; kind: "wave" | "thanks"; sent: boolean };
  // An admin's follow-up on your Wi-Fi report, answered right here. answer: your reply since it, or null.
  wifiReply?: { id: string; answer: "still" | "better" | null };
};

// "Fri 11 Dec, 1:00 pm" in office time.
const istWhen = (iso: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toLowerCase()}`;
};
const quoted = (s: string) => `“${s}”`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const LOOKBACK_DAYS = 30;

// Grievances arrive already stripped of their submitter ref — the type says so.
export async function feedFor(opts: { email: string | null; grievances: Omit<GrievanceRow, "submitterRef">[]; feedbackIds?: string[]; now: number }) {
  const since = new Date(opts.now - LOOKBACK_DAYS * 86_400_000).toISOString();

  // The bell is for things meant for you. New announcements and events are for everyone and
  // already count on the Feed badge, so they aren't repeated here; an event you said you'd go
  // to that then changes or is cancelled is yours, so that one rings (as its push does).
  const [events, going, away, employees, devices, claims, wifi, fixes] = await Promise.all([
    opts.email ? store.listEvents(new Date(opts.now).toISOString(), 500) : Promise.resolve([]),
    opts.email ? store.myRsvpEventIds(accountRef(`rsvp:${opts.email}`), opts.email) : Promise.resolve([] as string[]),
    opts.email ? store.listAwayByEmail(opts.email, 20) : Promise.resolve([]),
    opts.email ? store.listEmployees() : Promise.resolve([]),
    opts.email ? store.listDevices() : Promise.resolve([]),
    opts.email ? store.listClaims(opts.email) : Promise.resolve([]),
    opts.email ? store.listWifiByEmail(opts.email, 30) : Promise.resolve([]),
    opts.email ? store.listFixRequests({ email: opts.email }) : Promise.resolve([]),
  ]);

  const items: Notification[] = [];

  // Your reimbursement claims: approved, rejected or paid.
  for (const c of claims) {
    if (c.updatedAt < since || (c.status !== "approved" && c.status !== "rejected" && c.status !== "paid")) continue;
    const amount = `₹${(c.amountPaise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
    items.push({
      id: `claim-${c.id}-${c.status}`, kind: "claim", title: `Your ${amount} claim was ${c.status === "paid" ? "paid" : c.status}`, body: c.status === "rejected" ? c.reason : c.purpose, at: c.updatedAt, href: `/claims?claim=${encodeURIComponent(c.id)}`,
      detail: c.status === "approved" ? "Approved by an admin. It will be paid with the next payout." : c.status === "paid" ? "Paid. Nothing more to do." : `An admin turned it down: ${quoted(c.reason)}`,
      facts: [{ k: "Claim", v: `${c.purpose} · ${amount}` }, { k: "Status", v: cap(c.status) }, ...(c.status === "approved" ? [{ k: "Next", v: "Paid with the next payout" }] : [])],
      go: "Open claim",
    });
  }

  // Your Wi-Fi reports: an admin acknowledged one, marked it fixed, or followed up. Read from the
  // report itself, so each line points at something that really happened to it.
  for (const w of wifi) {
    const what = `${w.issue ?? "Wi-Fi"}${w.area ? ` · ${w.area}` : ""}`;
    const by = (name: string | null | undefined) => (name ? name.trim().split(/\s+/)[0] : "An admin");
    if (w.fixedAt && w.fixedAt >= since) {
      items.push({
        id: `wifi-${w.id}-fixed`, kind: "wifi", title: "Your Wi-Fi report was marked fixed", body: w.fixNote ?? what, at: w.fixedAt, href: "/wifi",
        detail: w.fixNote ? `${by(w.fixedBy)}: ${quoted(w.fixNote)}` : `${by(w.fixedBy)} marked it fixed. Still slow? Check again.`,
        facts: [{ k: "Report", v: what }, { k: "Status", v: "Fixed" }], go: "Open Wi-Fi",
      });
    } else if (w.ackAt && w.ackAt >= since) {
      items.push({
        id: `wifi-${w.id}-ack`, kind: "wifi", title: "Your Wi-Fi report was acknowledged", body: what, at: w.ackAt, href: "/wifi",
        detail: `${by(w.ackBy)} is looking into it.`, facts: [{ k: "Report", v: what }, { k: "Status", v: "Acknowledged" }], go: "Open Wi-Fi",
      });
    }
    if (w.followUp && w.followUpAt && w.followUpAt >= since) {
      items.push({
        id: `wifi-${w.id}-fu-${w.followUpAt}`, kind: "wifi", title: `${by(w.followUpBy)} about your Wi-Fi report`, body: w.followUp, at: w.followUpAt, href: "/wifi",
        detail: quoted(w.followUp), facts: [{ k: "Report", v: what }], go: "Open Wi-Fi",
        wifiReply: { id: w.id, answer: w.reply && w.replyAt && w.replyAt >= w.followUpAt ? w.reply : null },
      });
    }
  }

  // Devices: one you've been made the owner of (until you accept it), and one you have that an
  // admin asked you to return (until you return it or someone takes it over). An admin's reminder
  // brings the owner line back as new: its id carries the reminder's time.
  const me = opts.email?.toLowerCase();
  const company = devices.filter((d) => d.kind === "company");
  const devLog = me && company.length ? logByDevice(await store.listDeviceLog(company.map((d) => d.id), 2000)) : new Map<string, DeviceLogRow[]>();
  for (const d of company) {
    const log = devLog.get(d.id) ?? [];
    const asked = holderOf(log)?.email.toLowerCase() === me ? openReminder(log, "return") : null;
    if (asked && asked >= since) {
      items.push({
        id: `dev-${d.id}-return-${asked}`, kind: "device", title: `Please return ${d.name}`, body: "An admin asked you to return it", at: asked, href: `/devices?device=${d.id}`,
        detail: "An admin asked you to return it. Return it in the app with four condition photos when it's back on the shelf.",
        facts: [{ k: "Device", v: [d.name, d.model].filter(Boolean).join(" · ") }], go: "Open device",
      });
    }
    if (d.ownerAccepted || d.ownerEmail?.toLowerCase() !== me) continue;
    const nudged = openReminder(log, "accept");
    const at = nudged && nudged > d.updatedAt ? nudged : d.updatedAt;
    items.push({
      id: `dev-${d.id}-${at}`, kind: "device", title: `You're the owner of ${d.name}`, body: "Accept it with 4 condition photos", at, href: `/devices?device=${d.id}`,
      detail: "An admin made you the owner. It counts as yours once you accept it with four condition photos: front, back, screen and sides, and one extra.",
      facts: [{ k: "Device", v: [d.name, d.model].filter(Boolean).join(" · ") }, ...(d.serial ? [{ k: "Serial", v: d.serial }] : [])],
      go: "Open device",
    });
  }

  const mine = new Set(going);
  for (const e of events) {
    if (!e.updatedAt || e.updatedAt < since || !mine.has(e.id)) continue;
    items.push({
      id: `evt-${e.id}-${e.updatedAt??e.createdAt}`,
      kind: "event",
      title: `${e.cancelledAt?"Cancelled: ":e.updatedAt?"Updated: ":""}${e.title}`,
      body: `${fmtShortDate(e.startsAt)}${e.location ? ` · ${e.location}` : ""}`,
      at: e.updatedAt??e.createdAt,
      href: eventHref(e.id),
      detail: e.cancelledAt ? "It's cancelled. Your answer no longer counts." : "Something about it changed. You said you're going; your answer still stands.",
      facts: [{ k: "When", v: istWhen(e.startsAt) }, ...(e.location ? [{ k: "Where", v: e.location }] : []), { k: "Your answer", v: "Going" }],
      go: "Open event",
    });
  }

  // No 'awaiting review' items for admins: leave is approved in Zoho People.

  // A decision on your own request — only ever for a verified identity.
  for (const r of away) {
    if (r.status === "pending" || !r.decidedAt || r.decidedAt < since) continue;
    const what = r.type === "wfh" ? "Work from home" : `${r.leaveType ? LEAVE_LABELS[r.leaveType] : ""} leave`.trim();
    items.push({
      id: `away-${r.id}-${r.status}`,
      kind: "away",
      title: `${what} ${r.status}`,
      body: `${fmtShortDate(`${r.startDate}T00:00:00`)}${r.decidedBy ? ` · by ${r.decidedBy}` : ""}`,
      at: r.decidedAt,
      href: leaveHref(),
      detail: r.status === "approved" ? "It shows on your Days calendar." : r.decisionNote ? `It was turned down: ${quoted(r.decisionNote)}` : "It was turned down. Your Days calendar is unchanged.",
      facts: [{ k: r.type === "wfh" ? "Work from home" : "Leave", v: fmtShortDate(`${r.startDate}T00:00:00`) }, { k: "Status", v: cap(r.status) }, ...(r.decidedBy ? [{ k: "Decided by", v: r.decidedBy }] : [])],
      go: "Open Days",
    });
  }

  // Your requests to fix a past day, once an admin approved or declined them.
  for (const f of fixes) {
    if ((f.status !== "approved" && f.status !== "declined") || !f.decidedAt || f.decidedAt < since) continue;
    const day = fmtShortDate(`${f.date}T00:00:00`);
    const to = f.to === "office" ? "Office" : "Remote";
    items.push({
      id: `fix-${f.id}-${f.status}`, kind: "fix", title: `Your fix for ${day} was ${f.status}`, body: f.status === "declined" ? f.note : `Now ${to}`, at: f.decidedAt,
      href: `/days?month=${f.date.slice(0, 7)}&day=${f.date}`,
      detail: f.status === "approved" ? `${day} is now ${to}${f.to === "office" ? " and counts toward your office days" : ""}.` : `An admin declined it: ${quoted(f.note)}. You can ask again from Days.`,
      facts: [{ k: "Day", v: day }, { k: "Asked for", v: to }, { k: "Status", v: cap(f.status) }],
      go: "Open Days",
    });
  }

  // Only things that involve you: kudos you received (never kudos between other people), and the
  // tea round while it's open, you're in the office today, and you haven't answered.
  if (opts.email) {
    const email = opts.email;
    const today = todayIST();
    const person = (e: string) => employees.find((p) => p.email.toLowerCase() === e.toLowerCase());
    const first = (e: string) => ((person(e)?.name || e).split(/[\s@]/)[0]);
    const full = (e: string) => { const n = person(e)?.name; return n && !n.includes("@") ? n : cap(first(e)); };
    // Say hi needs both people opted in and in the office today; asked at most once per person.
    const reachable = new Map<string, Promise<boolean>>();
    const canHi = (e: string) => {
      const key = e.toLowerCase();
      if (!reachable.has(key)) reachable.set(key, (async () => !!person(e)?.sayHi && (await inOfficeToday(e, today)))());
      return reachable.get(key)!;
    };
    const sentToday = await store.listHiFrom(today, email);
    // Say hi allows one a day per person: once you've sent them anything else, there's nothing to offer.
    const replyTo = async (to: string, kind: "wave" | "thanks") => {
      const already = sentToday.find((h) => h.to.toLowerCase() === to.toLowerCase());
      if (already) return already.kind === kind ? { to, name: first(to), kind, sent: true } : undefined;
      return to.toLowerCase() !== email.toLowerCase() && (await canHi(email)) && (await canHi(to)) ? { to, name: first(to), kind, sent: false } : undefined;
    };

    const notices = await store.listNotices(200, { kinds: ["kudos"] });
    for (const n of notices) {
      // Wishes are grouped below, one row per occasion and day, so a birthday doesn't flood the bell.
      if (n.kind !== "kudos" || n.occasion || n.toEmail !== email || n.createdAt < since) continue;
      const from = n.authorEmail;
      items.push({
        id: `kudos-${n.id}`, kind: "kudos", title: `${(n.authorName || "Someone").split(/\s+/)[0]} gave you kudos`, body: n.body.slice(0, 80), at: n.createdAt, href: "/feed",
        detail: quoted(n.body), facts: [{ k: "From", v: n.authorName || (from ? full(from) : "Someone") }], go: "See it on the Feed",
        reply: from ? await replyTo(from, "thanks") : undefined,
      });
    }
    for (const g of groupWishes(notices, email, since, picsByEmail(employees))) {
      const n = g.wishes.length;
      items.push({ id: g.id, kind: "wish", title: g.title, body: g.body, at: g.at, href: "/notifications", wishes: g.wishes, detail: `${n === 1 ? "One person" : `${n} people`} wished you. Each new wish joins this one row.` });
    }
    for (const h of await store.listHiTo(today, email)) {
      const invite = INVITES.includes(h.kind);
      const name = full(h.from);
      items.push({
        id: `hi-${h.id}`, kind: "hi", title: hiTitle(h, first(h.from)), body: "", at: h.createdAt, href: invite ? "/notifications" : "/people",
        hi: { id: h.id, invite, reply: h.reply, from: first(h.from) },
        detail: invite ? `${first(h.from)} is in the office today and asked if you'd like to join.` : `${first(h.from)} is in the office today.`,
        facts: [{ k: "From", v: name }, { k: `${first(h.from)} today`, v: "In office" }],
        go: invite ? undefined : "Open People",
        reply: !invite && (h.kind === "wave" || h.kind === "five") ? await replyTo(h.from, "wave") : undefined,
      });
    }
    for (const h of sentToday) {
      // Dated when they answered, so the answer counts as unread for you.
      if (h.reply) items.push({ id: `hi-reply-${h.id}`, kind: "hi", title: hiReplyTitle(h, first(h.to)), body: "", at: h.repliedAt ?? h.createdAt, href: "/people", go: "Open People" });
    }
    const [times, checkinNudges, todayAttendance] = await Promise.all([
      snackTimes(),
      store.listCheckinNudges(today),
      store.getAttendance(email, today),
    ]);
    const myNudge = checkinNudges.find((n) => n.email === email);
    if (myNudge && !dayMode(todayAttendance)) {
      items.push({
        id: `checkin-${today}-${myNudge.at}`,
        kind: "checkin",
        title: "Reminder to check in",
        body: `${first(myNudge.by)} nudged everyone who hasn’t checked in today`,
        at: myNudge.at,
        href: "/",
        detail: "Mark today on Home so the office knows who's in.",
        go: "Open Today",
      });
    }
    items.push(...(await publishNudgesFor(email, today, opts.now, events)));
    const round = currentRound(new Date(opts.now), times);
    if (round?.open && (await inOfficeToday(email, today))) {
      // Answered rows stay while the round is open (saying what you chose, with Undo); they no
      // longer count as new, because their date doesn't change.
      const myTea = (await store.listTeaAnswers(today)).find((a) => a.round === round.id && a.email === email);
      {
        // Dated from when it became relevant to you: the later of the round starting and your
        // check-in. That makes it unread once (not on every check), even if you looked earlier.
        const roundStart = new Date(`${today}T${round.id === "am" ? "00:00" : times.amAt}:00+05:30`).toISOString();
        const checkIn = todayAttendance?.checkInAt ?? roundStart;
        items.push({
          id: `tea-${today}-${round.id}`, kind: "tea", title: `Tea round closes at ${clock(round.closesAt)}`, body: `For the ${clock(round.at)} round`, at: checkIn > roundStart ? checkIn : roundStart, href: "/snacks",
          detail: `Answer by ${clock(round.closesAt)} so the ${clock(round.at)} round is made for the right number of people.`,
          facts: [{ k: "Round", v: clock(round.at) }, { k: "Answers by", v: clock(round.closesAt) }],
          go: "Open Tea & snacks",
          tea: { round: round.id, at: clock(round.at), going: myTea ? myTea.going : null },
        });
      }
    }
  }

  // Your Feedback board items an admin marked Planned or Done: named ones by your email,
  // anonymous ones only by the ids this browser carries.
  const feedbackIds = opts.feedbackIds ?? [];
  if (opts.email || feedbackIds.length) {
    for (const u of feedbackUpdates(await store.listNotices(500, { kinds: ["suggestion"] }), opts.email, feedbackIds, since)) {
      const status = u.status === "planned" ? "Planned" : "Done";
      items.push({
        id: u.id, kind: "feedback", title: u.title, body: u.body, at: u.at, href: u.href,
        detail: `An admin moved your Feedback item to ${status}${u.reply ? ` and replied: ${quoted(u.reply)}` : "."}`,
        facts: [{ k: "Your item", v: u.item.slice(0, 80) }, { k: "Status", v: status }], go: "Open Feedback",
      });
    }
  }

  // Device-scoped: these rows came from ids the browser presented, never from a stored link.
  for (const g of opts.grievances) {
    if (g.status === "open") continue;
    items.push({
      id: `grv-${g.id}-${g.status}`,
      kind: "grievance",
      title: `Your feedback is ${g.status === "in_progress" ? "in progress" : "resolved"}`,
      body: g.body.slice(0, 80),
      at: g.updatedAt ?? g.createdAt,
      href: "/grievances",
      detail: `An admin moved your Speak up message to ${g.status === "in_progress" ? "In progress" : "Resolved"}. Only this device knows it was yours.`,
      facts: [{ k: "Status", v: g.status === "in_progress" ? "In progress" : "Resolved" }],
      go: "Open Speak up",
    });
  }

  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
}

export const unreadCount = (items: Notification[], lastSeen: string | null) =>
  lastSeen ? items.filter((i) => i.at > lastSeen).length : items.length;

// An admin's nudge from Publish rings for you until you've done what it asks: read the important
// announcement, or answer the upcoming event. Derived from the nudge log; who it reached isn't stored.
async function publishNudgesFor(email: string, today: string, now: number, upcoming: EventRow[]): Promise<Notification[]> {
  const nudges = await store.listPublishNudges(addDays(today, -7));
  if (!nudges.length) return [];
  const latest = new Map<string, PublishNudgeRow>();
  for (const n of nudges) latest.set(`${n.kind}:${n.itemId}`, n);
  const annIds = [...latest.values()].filter((n) => n.kind === "announcement").map((n) => n.itemId);
  const evIds = new Set([...latest.values()].filter((n) => n.kind === "event").map((n) => n.itemId));
  const events = upcoming.filter((e) => evIds.has(e.id) && !e.cancelledAt && Date.parse(e.startsAt) > now);
  const [acked, announcements, rsvps] = await Promise.all([
    annIds.length ? store.listAckedAnnouncementIds(email) : Promise.resolve([] as string[]),
    Promise.all(annIds.map((id) => store.getAnnouncement(id))),
    events.length ? store.listRsvpsFor(events.map((e) => e.id)) : Promise.resolve([]),
  ]);
  const me = email.toLowerCase();
  const read = new Set(acked);
  const answered = new Set(rsvps.filter((r) => r.email?.toLowerCase() === me).map((r) => r.eventId));
  const items: Notification[] = [];
  for (const a of announcements) {
    if (!a || read.has(a.id) || !popsUp(a, today, now)) continue;
    const n = latest.get(`announcement:${a.id}`)!;
    items.push({ id: `nudge-ann-${a.id}-${n.date}`, kind: "announcement", title: "1 announcement to read", body: quoted(a.title), at: n.at, href: boardHref(a.id),
      detail: "An admin asked everyone who hasn’t read it yet to have a look.", go: "Read it" });
  }
  for (const e of events) {
    if (answered.has(e.id)) continue;
    const n = latest.get(`event:${e.id}`)!;
    items.push({ id: `nudge-evt-${e.id}-${n.date}`, kind: "event", title: `Going to ${e.title}?`, body: `${fmtShortDate(e.startsAt)}${e.location ? ` · ${e.location}` : ""}`, at: n.at, href: eventHref(e.id),
      detail: "An admin asked everyone who hasn’t answered yet.", facts: [{ k: "When", v: istWhen(e.startsAt) }, ...(e.location ? [{ k: "Where", v: e.location }] : [])], go: "Answer" });
  }
  return items;
}
