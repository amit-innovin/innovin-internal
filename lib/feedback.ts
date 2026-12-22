// The Feedback board (/feedback): public suggestions anyone can post, with their name or
// anonymously. Everyone can add "Me too"; admins mark an item Planned or Done and can reply.
// Pure, so the API, notifications and tests agree. Items are notices of kind "suggestion"
// (no table of their own), and "Me too" is a notice reaction with its own emoji.
import type { Pic } from "./picture-choices";
import type { FeedbackCategory, FeedbackStatus, NoticeReaction, NoticeRow } from "./types";

// The order the composer offers them in.
export const FEEDBACK_CATEGORIES: readonly FeedbackCategory[] = ["Office", "Snacks", "App", "Other"];
export const FEEDBACK_STATUSES: readonly FeedbackStatus[] = ["open", "planned", "done"];
// "Me too" is stored as this reaction. It is never one of the Feed's reactions.
export const ME_TOO = "🙋";
export const FEEDBACK_MAX = 1000;
export const REPLY_MAX = 1000;

export const isCategory = (v: unknown): v is FeedbackCategory => typeof v === "string" && (FEEDBACK_CATEGORIES as readonly string[]).includes(v);
export const isStatus = (v: unknown): v is FeedbackStatus => typeof v === "string" && (FEEDBACK_STATUSES as readonly string[]).includes(v);

// What the board sends to the browser. Never an email; an anonymous item has no author at all.
export type FeedbackItem = {
  id: string;
  category: FeedbackCategory;
  status: FeedbackStatus;
  text: string;
  reply: string | null;
  // The author's name, or null when it was posted anonymously.
  who: string | null;
  // Their picture; null when anonymous (it could point back at them) or not chosen.
  pic: Pic | null;
  at: string;
  // Anonymous items carry only the day they were posted, so show a day, not a time.
  dayOnly: boolean;
  votes: number;
  voted: boolean;
  mine: boolean;
};

// Whether the viewer posted it: their email for a named item, this device's cookie for an
// anonymous one (nothing else links an anonymous item to anyone).
export const isMine = (n: Pick<NoticeRow, "id" | "authorEmail">, viewer: string, deviceIds: readonly string[]) =>
  (!!n.authorEmail && n.authorEmail.toLowerCase() === viewer.toLowerCase()) || deviceIds.includes(n.id);

export function boardItems(rows: NoticeRow[], reactions: NoticeReaction[], viewer: string, deviceIds: readonly string[], picOf: (email: string | null) => Pic | null = () => null): FeedbackItem[] {
  const me = viewer.toLowerCase();
  return rows.filter((n) => n.kind === "suggestion").map((n) => {
    const votes = reactions.filter((r) => r.noticeId === n.id && r.emoji === ME_TOO);
    return {
      id: n.id,
      category: isCategory(n.category) ? n.category : "Other",
      status: isStatus(n.status) ? n.status : "open",
      text: n.body,
      reply: n.reply ?? null,
      who: n.anonymous ? null : n.authorName || "Someone",
      pic: n.anonymous ? null : picOf(n.authorEmail),
      at: n.createdAt,
      dayOnly: n.anonymous,
      votes: votes.length,
      voted: votes.some((r) => r.email.toLowerCase() === me),
      mine: isMine(n, viewer, deviceIds),
    };
  });
}

export type FeedbackSort = "top" | "new";

// Most wanted: most Me too first, newest breaking ties. Newest: by date.
export function sortItems<T extends Pick<FeedbackItem, "votes" | "at">>(items: T[], sort: FeedbackSort): T[] {
  return [...items].sort((a, b) => (sort === "top" ? b.votes - a.votes : 0) || b.at.localeCompare(a.at));
}

export const statusCounts = (items: Pick<FeedbackItem, "status">[]) =>
  Object.fromEntries(FEEDBACK_STATUSES.map((s) => [s, items.filter((i) => i.status === s).length])) as Record<FeedbackStatus, number>;

// Notifications for the author when an admin marks their item Planned or Done.
export type FeedbackUpdate = { id: string; title: string; body: string; at: string; href: string; item: string; status: "planned" | "done"; reply: string | null };
export function feedbackUpdates(rows: NoticeRow[], viewer: string | null, deviceIds: readonly string[], since: string): FeedbackUpdate[] {
  return rows
    .filter((n) => n.kind === "suggestion" && (n.status === "planned" || n.status === "done") && n.decidedAt && n.decidedAt >= since
      && isMine(n, viewer ?? "", deviceIds))
    .map((n) => ({
      id: `feedback-${n.id}-${n.status}`,
      title: n.status === "planned" ? "Your feedback is planned" : "Your feedback is done",
      body: (n.reply || n.body).slice(0, 80),
      at: n.decidedAt!,
      // Straight to the tab the item is now on.
      href: `/feedback?show=${n.status}`,
      item: n.body,
      status: n.status as "planned" | "done",
      reply: n.reply || null,
    }));
}
