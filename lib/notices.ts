import type { Pic } from "./picture-choices";
import { store } from "./store";
import type { NoticeRow } from "./types";

// The kinds that are Feed posts. Feedback board items ("suggestion") live on /feedback only.
export const FEED_NOTICE_KINDS: NoticeRow["kind"][] = ["quote", "feedback", "kudos", "poll"];
// The newest Feed posts (no wishes, no Feedback items), for anything that acts on a Feed post.
export const feedNotices = (limit: number) => store.listNotices(limit, { kinds: FEED_NOTICE_KINDS, occasion: "exclude" });

// ❤️ Love, 💡 Brilliant, 😂 Haha on the Feed. 👍 stays valid so older reactions still count.
export const NOTICE_REACTIONS = ["❤️", "💡", "😂", "👍"] as const;
// teamOf maps an author to their team (Zoho department) and picOf to their picture. Both are worked
// out here, before the author's email is dropped, and an anonymous note never gets either.
export async function noticeBoard(email: string, teamOf: (authorEmail: string) => string | null = () => null, picOf: (authorEmail: string) => Pic | null = () => null) {
  // Private wishes are left out at the store, so they never reach the Feed or crowd real posts out of this window.
  const rows = await feedNotices(100);
  const reactions = await store.listNoticeReactions(rows.map(n => n.id));
  return rows.map(({ authorEmail, project: _project, ...row }) => ({
    ...row,
    team: !row.anonymous && authorEmail ? teamOf(authorEmail) : null,
    authorPic: !row.anonymous && authorEmail ? picOf(authorEmail) : null,
    // Whether the viewer wrote it. The author's email itself never leaves the server.
    mine: !!authorEmail && authorEmail === email,
    reactions: NOTICE_REACTIONS.map(emoji => ({
      emoji,
      count: reactions.filter(r => r.noticeId === row.id && r.emoji === emoji).length,
      mine: reactions.some(r => r.noticeId === row.id && r.emoji === emoji && r.email === email),
    })),
  }));
}
export type PublicNotice = Awaited<ReturnType<typeof noticeBoard>>[number];
