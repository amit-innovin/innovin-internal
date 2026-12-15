import { describe, expect, it } from "vitest";
import { FEEDBACK_CATEGORIES, ME_TOO, boardItems, feedbackUpdates, isCategory, isMine, isStatus, sortItems, statusCounts } from "@/lib/feedback";
import type { NoticeReaction, NoticeRow } from "@/lib/types";

const ME = "me@innovinlabs.com";
let n = 0;
const item = (over: Partial<NoticeRow>): NoticeRow => ({
  id: `f${++n}`, kind: "suggestion", title: "", body: "More plug points", attribution: "", color: "purple", anonymous: false,
  authorEmail: "a@innovinlabs.com", authorName: "Asha Nair", createdAt: "2026-12-10T05:00:00.000Z", category: "Office", status: "open", ...over,
});
const vote = (noticeId: string, email: string, emoji = ME_TOO): NoticeReaction => ({ noticeId, email, emoji });

describe("feedback board", () => {
  it("offers the categories in the order Office, Snacks, App, Other", () => {
    expect(FEEDBACK_CATEGORIES).toEqual(["Office", "Snacks", "App", "Other"]);
    expect(isCategory("Snacks")).toBe(true);
    expect(isCategory("snacks")).toBe(false);
    expect(isStatus("planned")).toBe(true);
    expect(isStatus("resolved")).toBe(false);
  });

  it("counts Me too, knows your own vote, and never sends an email", () => {
    const a = item({});
    const [row] = boardItems([a], [vote(a.id, ME), vote(a.id, "b@innovinlabs.com"), vote(a.id, "c@innovinlabs.com", "❤️")], ME, []);
    expect(row).toMatchObject({ id: a.id, who: "Asha Nair", votes: 2, voted: true, mine: false, status: "open", category: "Office", dayOnly: false });
    expect(JSON.stringify(row)).not.toContain("@innovinlabs.com");
  });

  it("shows anonymous items as Anonymous, by day, and yours only on the device that posted them", () => {
    const anon = item({ anonymous: true, authorEmail: null, authorName: null });
    expect(boardItems([anon], [], ME, [])[0]).toMatchObject({ who: null, dayOnly: true, mine: false });
    expect(boardItems([anon], [], ME, [anon.id])[0].mine).toBe(true);
    expect(isMine(item({ authorEmail: "ME@innovinlabs.com" }), ME, [])).toBe(true);
  });

  it("ignores other notice kinds and falls back for odd stored values", () => {
    const odd = item({ category: undefined, status: undefined });
    expect(boardItems([item({ kind: "quote" }), odd], [], ME, [])).toEqual([expect.objectContaining({ id: odd.id, category: "Other", status: "open" })]);
  });

  it("sorts by most wanted (newest breaks ties) or by newest", () => {
    const rows = [
      { id: "a", votes: 1, at: "2026-12-01" },
      { id: "b", votes: 5, at: "2026-11-01" },
      { id: "c", votes: 1, at: "2026-12-05" },
    ];
    expect(sortItems(rows, "top").map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(sortItems(rows, "new").map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(statusCounts([{ status: "open" }, { status: "done" }, { status: "open" }])).toEqual({ open: 2, planned: 0, done: 1 });
  });

  it("tells the author when their item is planned or done, with the reply", () => {
    const since = "2026-12-01T00:00:00.000Z";
    const named = item({ authorEmail: ME, status: "planned", reply: "Next month", decidedAt: "2026-12-12T00:00:00.000Z" });
    const anon = item({ anonymous: true, authorEmail: null, authorName: null, status: "done", decidedAt: "2026-12-13T00:00:00.000Z" });
    const others = item({ status: "done", decidedAt: "2026-12-13T00:00:00.000Z" });
    const old = item({ authorEmail: ME, status: "done", decidedAt: "2026-11-01T00:00:00.000Z" });
    const open = item({ authorEmail: ME, status: "open", decidedAt: null });
    const rows = [named, anon, others, old, open];
    expect(feedbackUpdates(rows, ME, [], since)).toEqual([{ id: `feedback-${named.id}-planned`, title: "Your feedback is planned", body: "Next month", at: named.decidedAt, href: "/feedback?show=planned", item: named.body, status: "planned", reply: "Next month" }]);
    expect(feedbackUpdates(rows, null, [anon.id], since).map((u) => u.title)).toEqual(["Your feedback is done"]);
  });
});
