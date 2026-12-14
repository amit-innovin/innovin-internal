import { eventHref, leaveHref } from "./journey";
import { accountRef } from "./submitter";
import { dayMode } from "./days";
import { fmtShortDate } from "./format";
import { LEAVE_LABELS } from "./leave";
import { checkedInToday, snackTimes } from "./snack-times";
import { hiReplyTitle, hiTitle, INVITES } from "./hi";
import { currentRound } from "./snacks-rules";
import { store } from "./store";
import { todayIST } from "./time";
import { groupWishes } from "./wishes";
import { feedbackUpdates } from "./feedback";

// "11:00", "3:30", "4 PM", as the app says times elsewhere.
const clock = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); const h12 = h % 12 || 12; return m === 0 && h >= 12 ? `${h12} PM` : `${h12}:${String(m).padStart(2, "0")}`; };
import type { GrievanceRow } from "./types";

// The notification feed is derived, not stored: there is no notifications table, just a read of
// what already happened plus a per-viewer "last seen" marker for the unread count. That keeps
// it honest — nothing can claim an event that didn't happen to a row somewhere.
//
// Grievance items are the exception in how they're scoped: the app holds no link from a
// grievance to a person, so they're resolved from the ids the browser itself supplies. That's
// also why they can never be pushed (see PushSubscriptionRow).

export type Notification = {
  id: string;
  kind: "announcement" | "event" | "away" | "grievance" | "kudos" | "tea" | "hi" | "checkin" | "device" | "claim" | "fix" | "wish" | "feedback";
  // Say hi invites you received: answer inline. yes/no once answered.
  hi?: { id: string; invite: boolean; reply: "yes" | "no" | null; from: string };
  // Birthday or anniversary wishes for you, grouped: read them right here (they're never on the Feed).
  wishes?: { from: string; text: string }[];
  title: string;
  body: string;
  at: string;
  href: string;
};

const LOOKBACK_DAYS = 30;

// Grievances arrive already stripped of their submitter ref — the type says so.
export async function feedFor(opts: { email: string | null; grievances: Omit<GrievanceRow, "submitterRef">[]; feedbackIds?: string[]; now: number }) {
  const since = new Date(opts.now - LOOKBACK_DAYS * 86_400_000).toISOString();

  // The bell is for things meant for you. New announcements and events are for everyone and
  // already count on the Feed badge, so they aren't repeated here; an event you said you'd go
  // to that then changes or is cancelled is yours, so that one rings (as its push does).
  const [events, going, away, employees, devices, claims, fixes] = await Promise.all([
    opts.email ? store.listEvents(new Date(opts.now).toISOString(), 500) : Promise.resolve([]),
    opts.email ? store.myRsvpEventIds(accountRef(`rsvp:${opts.email}`), opts.email) : Promise.resolve([] as string[]),
    opts.email ? store.listAwayByEmail(opts.email, 20) : Promise.resolve([]),
    opts.email ? store.listEmployees() : Promise.resolve([]),
    opts.email ? store.listDevices() : Promise.resolve([]),
    opts.email ? store.listClaims(opts.email) : Promise.resolve([]),
    opts.email ? store.listFixRequests({ email: opts.email }) : Promise.resolve([]),
  ]);

  const items: Notification[] = [];

  // Your reimbursement claims: approved, rejected or paid.
  for (const c of claims) {
    if (c.updatedAt < since || (c.status !== "approved" && c.status !== "rejected" && c.status !== "paid")) continue;
    const amount = `₹${(c.amountPaise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
    items.push({ id: `claim-${c.id}-${c.status}`, kind: "claim", title: `Your ${amount} claim was ${c.status === "paid" ? "paid" : c.status}`, body: c.status === "rejected" ? c.reason : c.purpose, at: c.updatedAt, href: "/claims" });
  }

  // Your fix requests, once decided: approved, or declined with the admin's note.
  for (const f of fixes) {
    if ((f.status !== "approved" && f.status !== "declined") || !f.decidedAt || f.decidedAt < since) continue;
    const day = new Date(`${f.date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");
    items.push({ id: `fix-${f.id}-${f.status}`, kind: "fix", title: `Your fix for ${day} ${f.status === "approved" ? "was approved" : "wasn't approved"}`, body: f.status === "declined" ? f.note : "", at: f.decidedAt, href: "/days" });
  }

  // A company device you've been made the owner of, until you accept it.
  for (const d of devices) {
    if (d.kind !== "company" || d.ownerAccepted || d.ownerEmail?.toLowerCase() !== opts.email?.toLowerCase()) continue;
    items.push({ id: `dev-${d.id}-${d.updatedAt}`, kind: "device", title: `You're the owner of ${d.name}`, body: "Accept it to take responsibility for it", at: d.updatedAt, href: "/devices" });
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
    });
  }

  // Only things that involve you: kudos you received (never kudos between other people), and the
  // tea round while it's open, you're checked in today, and you haven't answered.
  if (opts.email) {
    const email = opts.email;
    const notices = await store.listNotices(200, { kinds: ["kudos"] });
    for (const n of notices) {
      // Wishes are grouped below, one row per occasion and day, so a birthday doesn't flood the bell.
      if (n.kind !== "kudos" || n.occasion || n.toEmail !== email || n.createdAt < since) continue;
      items.push({ id: `kudos-${n.id}`, kind: "kudos", title: `${(n.authorName || "Someone").split(/\s+/)[0]} gave you kudos`, body: n.body.slice(0, 80), at: n.createdAt, href: "/feed" });
    }
    for (const g of groupWishes(notices, email, since)) {
      items.push({ id: g.id, kind: "wish", title: g.title, body: g.body, at: g.at, href: "/notifications", wishes: g.wishes });
    }
    const today = todayIST();
    const first = (e: string) => ((employees.find((p) => p.email === e)?.name || e).split(/[\s@]/)[0]);
    for (const h of await store.listHiTo(today, email)) {
      items.push({ id: `hi-${h.id}`, kind: "hi", title: hiTitle(h, first(h.from)), body: "", at: h.createdAt, href: "/notifications", hi: { id: h.id, invite: INVITES.includes(h.kind), reply: h.reply, from: first(h.from) } });
    }
    for (const h of await store.listHiFrom(today, email)) {
      // Dated when they answered, so the answer counts as unread for you.
      if (h.reply) items.push({ id: `hi-reply-${h.id}`, kind: "hi", title: hiReplyTitle(h, first(h.to)), body: "", at: h.repliedAt ?? h.createdAt, href: "/" });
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
      });
    }
    const round = currentRound(new Date(opts.now), times);
    if (round?.open && (await checkedInToday(email, today))) {
      const answered = (await store.listTeaAnswers(today)).some((a) => a.round === round.id && a.email === email);
      if (!answered) {
        // Dated from when it became relevant to you: the later of the round starting and your
        // check-in. That makes it unread once (not on every check), even if you looked earlier.
        const roundStart = new Date(`${today}T${round.id === "am" ? "00:00" : times.amAt}:00+05:30`).toISOString();
        const checkIn = todayAttendance?.checkInAt ?? roundStart;
        items.push({ id: `tea-${today}-${round.id}`, kind: "tea", title: `Tea round closes at ${clock(round.closesAt)}`, body: `Answer by ${clock(round.closesAt)} for the ${clock(round.at)} round`, at: checkIn > roundStart ? checkIn : roundStart, href: "/snacks" });
      }
    }
  }

  // Your Feedback board items an admin marked Planned or Done: named ones by your email,
  // anonymous ones only by the ids this browser carries.
  const feedbackIds = opts.feedbackIds ?? [];
  if (opts.email || feedbackIds.length) {
    for (const u of feedbackUpdates(await store.listNotices(500, { kinds: ["suggestion"] }), opts.email, feedbackIds, since)) {
      items.push({ id: u.id, kind: "feedback", title: u.title, body: u.body, at: u.at, href: u.href });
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
    });
  }

  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
}

export const unreadCount = (items: Notification[], lastSeen: string | null) =>
  lastSeen ? items.filter((i) => i.at > lastSeen).length : items.length;
