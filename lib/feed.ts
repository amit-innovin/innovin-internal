// Everything on the Feed, newest first, plus what's new for the viewer (the catch-up stack) and
// what's still waiting for their answer.
import { collectTeams, defaultSeenAt, hideUnvoted, newPostIds, openItems } from "./feed-rules";
import { celebrationsFor, pollResults } from "./member-features";
import { noticeBoard, type PublicNotice } from "./notices";
import type { Pic } from "./picture-choices";
import { picsByEmail } from "./pictures";
import { store } from "./store";
import { accountRef } from "./submitter";
import { todayIST } from "./time";
import { isWished } from "./wishes";
import { zohoPeople } from "./zoho-people";

type Reactions = PublicNotice["reactions"];
export type FeedPost =
  | { type: "announcement"; id: string; title: string; body: string; tag: string; at: string; pinned: boolean; important: boolean; authorName: string | null; authorPic: Pic | null; pinnedUntil: string | null; acked: boolean; editedAt: string | null }
  | { type: "event"; id: string; title: string; body: string; category: string; startsAt: string; endsAt: string | null; location: string; going: number; mine: boolean; cancelled: boolean; at: string }
  | { type: "quote" | "feedback"; id: string; title: string; body: string; attribution: string; color: string; authorName: string | null; authorPic: Pic | null; anonymous: boolean; image: string | null; team: string | null; at: string; reactions: Reactions; mine: boolean }
  | { type: "kudos"; id: string; body: string; fromName: string | null; fromPic: Pic | null; toName: string | null; team: string | null; at: string; reactions: Reactions; mine: boolean }
  // total, votes and pct are null until the viewer has voted or the poll has closed.
  | { type: "poll"; id: string; question: string; authorName: string | null; authorPic: Pic | null; closesAt: string | null; closed: boolean; total: number | null; options: { label: string; votes: number | null; pct: number | null; mine: boolean }[]; team: string | null; at: string; reactions: Reactions; mine: boolean };

export async function feedFor(viewer: string) {
  const now = Date.now();
  const today = todayIST();
  const [zoho, employees] = await Promise.all([zohoPeople(), store.listEmployees()]);
  const teamOf = (email: string) => zoho.get(email.toLowerCase())?.team ?? null;
  const picOf = picsByEmail(employees);
  const [notices, announcements, events, acked, wishes] = await Promise.all([
    noticeBoard(viewer, teamOf, picOf),
    store.listAnnouncements(20),
    store.listEvents(new Date(now - 12 * 3600_000).toISOString(), 30),
    store.listAckedAnnouncementIds(viewer),
    // Private wishes never reach the Feed; they're read here only for the sender's own "Wish sent".
    store.listNotices(200, { kinds: ["kudos"], occasion: "only" }),
  ]);
  const mySent = [
    ...wishes.filter((w) => w.authorEmail?.toLowerCase() === viewer.toLowerCase()),
    ...notices.filter((n) => n.kind === "kudos" && n.mine).map((n) => ({ kind: n.kind, toEmail: n.toEmail, createdAt: n.createdAt, authorEmail: viewer })),
  ];
  const polls = notices.filter((n) => n.kind === "poll");
  const [votes, counts, mine] = await Promise.all([
    store.listPollVotes(polls.map((p) => p.id)),
    store.rsvpCounts(events.map((e) => e.id)),
    store.myRsvpEventIds(accountRef(`rsvp:${viewer}`), viewer),
  ]);
  const myEvents = new Set(mine);
  const ackedIds = new Set(acked);
  // Teams that have posts, for the Team highlights chips.
  const teams = collectTeams(notices.map((n) => n.team));

  const posts: FeedPost[] = [
    ...announcements.map((a) => ({
      type: "announcement" as const, id: a.id, title: a.title, body: a.body, tag: a.tag, at: a.createdAt,
      important: !!a.important, authorName: a.authorName ?? null, authorPic: picOf(a.authorEmail), pinnedUntil: a.pinnedUntil ?? null, acked: ackedIds.has(a.id),
      editedAt: a.editedAt ?? null,
      // Pinned to the top only while its pin lasts (Publish › Pin to the top of the Feed until), important or not.
      pinned: !!a.pinnedUntil && a.pinnedUntil >= today,
    })),
    ...events.map((e) => ({ type: "event" as const, id: e.id, title: e.title, body: e.body, category: e.category, startsAt: e.startsAt, endsAt: e.endsAt ?? null, location: e.location, going: counts[e.id] ?? 0, mine: myEvents.has(e.id), cancelled: !!e.cancelledAt, at: e.createdAt })),
    // noticeBoard already leaves Feedback board items out; this keeps the type honest too.
    ...notices.filter((n): n is typeof n & { kind: Exclude<typeof n.kind, "suggestion"> } => n.kind !== "suggestion").map((n): FeedPost => {
      const team = n.team;
      if (n.kind === "poll") {
        const closed = !!n.closesAt && Date.parse(n.closesAt) < now;
        const results = hideUnvoted({ closed, ...pollResults(n.options ?? [], votes.filter((v) => v.noticeId === n.id), viewer) });
        return { type: "poll", id: n.id, question: n.title, authorName: n.authorName, authorPic: n.authorPic, closesAt: n.closesAt ?? null, ...results, team, at: n.createdAt, reactions: n.reactions, mine: n.mine };
      }
      if (n.kind === "kudos") return { type: "kudos", id: n.id, body: n.body, fromName: n.authorName, fromPic: n.authorPic, toName: n.toName ?? null, team, at: n.createdAt, reactions: n.reactions, mine: n.mine };
      return { type: n.kind, id: n.id, title: n.title, body: n.body, attribution: n.attribution ?? "", color: n.color, authorName: n.anonymous ? null : n.authorName, authorPic: n.anonymous ? null : n.authorPic, anonymous: n.anonymous, image: n.image ?? null, team, at: n.createdAt, reactions: n.reactions, mine: n.mine };
    }),
  ];
  const pinned = (p: FeedPost) => p.type === "announcement" && p.pinned;
  posts.sort((a, b) => Number(pinned(b)) - Number(pinned(a)) || b.at.localeCompare(a.at));

  const me = employees.find((e) => e.email === viewer);
  const seenAt = me?.feedSeenAt ?? defaultSeenAt(today);
  const people = employees.filter((e) => e.email !== viewer && !e.leftOn).map((e) => ({ email: e.email, name: e.name || e.email })).sort((a, b) => a.name.localeCompare(b.name));
  return {
    posts,
    seenAt,
    // The catch-up stack, oldest first. Important announcements come through their own sheet.
    newIds: newPostIds(posts.map((p) => ({ id: p.id, at: p.at, type: p.type, important: p.type === "announcement" && p.important, mine: "reactions" in p && p.mine })), seenAt, now),
    open: openItems(posts, now),
    // Never your own birthday: the card asks you to send a wish. A wish (or any kudos) you sent them today counts.
    celebrations: celebrationsFor(employees, today, zoho).filter((c) => c.email !== viewer).map((c) => ({
      ...c,
      wished: isWished(mySent, viewer, c.email, today),
    })),
    people,
    teams,
  };
}
// What /api/feed returns. Admin moderation and RSVP headcounts stay in the Admin app.
export type Feed = Awaited<ReturnType<typeof feedFor>>;
