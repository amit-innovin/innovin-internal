import { describe, expect, it } from "vitest";
import { celebrationWhen, collectTeams, defaultSeenAt, hideUnvoted, inEarlier, matchesFilter, matchesTeam, parseFeedFilter, myPostLine, newPostIds, openItems, upNextAnnouncements } from "@/lib/feed-rules";

const NOW = Date.parse("2026-11-18T06:00:00Z");
const at = (h: number) => new Date(NOW - h * 3600_000).toISOString();

describe("newPostIds", () => {
  const posts = [
    { id: "old", type: "quote", at: at(8 * 24) },
    { id: "b", type: "kudos", at: at(2) },
    { id: "a", type: "poll", at: at(5) },
    { id: "imp", type: "announcement", at: at(1), important: true },
    { id: "seen", type: "quote", at: at(10) },
  ];
  it("keeps unseen posts from the last 7 days, oldest first, without important announcements", () =>
    expect(newPostIds(posts, at(9), NOW)).toEqual(["a", "b"]));
  it("keeps a post made while you were mid-stack new for next time", () =>
    expect(newPostIds([{ id: "late", type: "quote", at: at(1) }], at(2), NOW)).toEqual(["late"]));
  it("never counts your own posts as new to you", () =>
    expect(newPostIds([{ id: "mine", type: "kudos", at: at(1), mine: true }, { id: "theirs", type: "kudos", at: at(1) }], at(9), NOW)).toEqual(["theirs"]));
  it("starts a first-time reader at the beginning of yesterday, office time", () =>
    expect(defaultSeenAt("2026-11-18")).toBe("2026-11-16T18:30:00.000Z"));
});

describe("openItems", () => {
  const future = new Date(NOW + 86_400_000).toISOString();
  const poll = (id: string, mine: boolean, closed = false) => ({ type: "poll" as const, id, closed, options: [{ mine }, { mine: false }] });
  it("lists unanswered upcoming events and open polls you haven't voted in", () => {
    const posts = [
      { type: "event" as const, id: "e1", mine: false, cancelled: false, startsAt: future },
      { type: "event" as const, id: "e2", mine: true, cancelled: false, startsAt: future },
      { type: "event" as const, id: "e3", mine: false, cancelled: true, startsAt: future },
      { type: "event" as const, id: "e4", mine: false, cancelled: false, startsAt: at(1) },
      poll("p1", false), poll("p2", true), poll("p3", false, true),
      { type: "quote" as const, id: "q" },
    ];
    expect(openItems(posts, NOW)).toEqual(["e1", "p1"]);
  });
});

describe("hideUnvoted", () => {
  const poll = { closed: false, total: 3, options: [{ label: "A", votes: 2, pct: 67, mine: false }, { label: "B", votes: 1, pct: 33, mine: false }] };
  it("hides counts until you vote", () =>
    expect(hideUnvoted(poll)).toEqual({ closed: false, total: null, options: [{ label: "A", votes: null, pct: null, mine: false }, { label: "B", votes: null, pct: null, mine: false }] }));
  it("shows them once you voted or the poll closed", () => {
    const voted = { ...poll, options: [{ ...poll.options[0], mine: true }, poll.options[1]] };
    expect(hideUnvoted(voted)).toEqual(voted);
    expect(hideUnvoted({ ...poll, closed: true })).toEqual({ ...poll, closed: true });
  });
});

describe("myPostLine", () => {
  it("says what you posted", () => {
    expect(myPostLine({ type: "kudos", toName: "Meera" })).toBe("You gave kudos to Meera");
    expect(myPostLine({ type: "poll", question: "Biryani or pizza?" })).toBe("Your poll: Biryani or pizza?");
    expect(myPostLine({ type: "quote" })).toBe("You shared a quote");
    expect(myPostLine({ type: "feedback" })).toBe("You shared feedback");
    expect(myPostLine({ type: "event" })).toBeNull();
  });
});

describe("inEarlier", () => {
  const imp = (extra: object) => ({ id: "i", type: "announcement", important: true, acked: false, pinnedUntil: "2026-11-20", ...extra });
  it("keeps posts in the stack out of Earlier", () => expect(inEarlier({ id: "a", type: "quote" }, new Set(["a"]), "2026-11-18")).toBe(false));
  it("holds back an important announcement only while its sheet is still due", () => {
    expect(inEarlier(imp({}), new Set(), "2026-11-18")).toBe(false);
    expect(inEarlier(imp({ acked: true }), new Set(), "2026-11-18")).toBe(true);
    // Its pin date passed before this person saw it: it must still be findable.
    expect(inEarlier(imp({ pinnedUntil: "2026-11-17" }), new Set(), "2026-11-18")).toBe(true);
  });
});

describe("upNextAnnouncements", () => {
  it("shows active announcements newest first and excludes kudos, quotes, feedback, polls, and events", () => {
    const posts = [
      { id: "kudos-1", type: "kudos", at: at(1) },
      { id: "quote-1", type: "quote", at: at(1) },
      { id: "feedback-1", type: "feedback", at: at(1) },
      { id: "poll-1", type: "poll", at: at(1) },
      { id: "event-1", type: "event", at: at(1) },
      { id: "ann-expired", type: "announcement", at: at(2), pinnedUntil: "2026-11-17" },
      { id: "ann-stale", type: "announcement", at: at(15 * 24), pinned: false, pinnedUntil: null },
      { id: "ann-pinned", type: "announcement", at: at(48), pinned: true, pinnedUntil: "2026-11-20" },
      { id: "ann-recent", type: "announcement", at: at(3), important: true, pinnedUntil: null },
    ];
    expect(upNextAnnouncements(posts, "2026-11-18", NOW).map((p) => p.id)).toEqual(["ann-recent", "ann-pinned"]);
  });
});

describe("teams", () => {
  it("collects unique teams, first casing kept, sorted", () => {
    expect(collectTeams(["Engineering", " engineering ", null, "", "Design"])).toEqual(["Design", "Engineering"]);
  });
  it("matches a selected team case-insensitively, and everything when none is selected", () => {
    expect(matchesTeam({ team: "Engineering" }, "engineering")).toBe(true);
    expect(matchesTeam({ team: "Design" }, "Engineering")).toBe(false);
    expect(matchesTeam({ team: null }, null)).toBe(true);
  });
});

describe("kind filters", () => {
  it("reads the filters the app links to, and ignores anything else", () => {
    expect(parseFeedFilter("event")).toBe("event");
    expect(parseFeedFilter(" Kudos ")).toBe("kudos");
    expect(parseFeedFilter("unknown")).toBeNull();
    expect(parseFeedFilter(null)).toBeNull();
    expect(parseFeedFilter("constructor")).toBeNull();
  });
  it("Posts covers quotes and feedback; no filter matches everything", () => {
    expect(matchesFilter({ type: "quote" }, "post")).toBe(true);
    expect(matchesFilter({ type: "feedback" }, "post")).toBe(true);
    expect(matchesFilter({ type: "kudos" }, "post")).toBe(false);
    expect(matchesFilter({ type: "event" }, "event")).toBe(true);
    expect(matchesFilter({ type: "poll" }, null)).toBe(true);
  });
});

describe("celebrationWhen", () => {
  // Wednesday 16 December 2026.
  const today = "2026-12-16";
  it("names today, tomorrow, the rest of this week, then next week", () => {
    expect(celebrationWhen("2026-12-16", today)).toBe("Today");
    expect(celebrationWhen("2026-12-17", today)).toBe("Tomorrow");
    expect(celebrationWhen("2026-12-19", today)).toBe("Saturday");
    expect(celebrationWhen("2026-12-20", today)).toBe("Sunday");
    expect(celebrationWhen("2026-12-21", today)).toBe("Next Mon");
    expect(celebrationWhen("2026-12-22", today)).toBe("Next Tue");
  });
  it("works across a month and a year", () => {
    expect(celebrationWhen("2027-01-01", "2026-12-31")).toBe("Tomorrow");
    expect(celebrationWhen("2027-01-04", "2026-12-31")).toBe("Next Mon");
  });
});
