import { describe, expect, it } from "vitest";
import type { DaysView } from "@/lib/days";
import type { FeedPost } from "@/lib/feed";
import { barPct, eventsAhead, fixTarget, homeItems, justArrived, layoutMarks, pollToShow, recentFixDays, shortClock, todoState, topSnacks } from "@/lib/home";
import type { SnackRow, Snacks, Tea } from "@/lib/queries";

// Wednesday 16 Dec 2026, a working day, not marked yet.
const day = (date: string, extra: Partial<DaysView["days"][number]> = {}) =>
  ({ date, mode: null, working: true, closed: null, leave: null, planned: false, fixable: false, fix: null, ...extra }) as DaysView["days"][number];
const view = (over: Partial<DaysView> = {}) => ({
  today: "2026-12-16", month: "2026-12", me: null,
  days: [day("2026-12-14", { fixable: true }), day("2026-12-15", { fixable: true, mode: "office" }), day("2026-12-16")],
  ...over,
}) as DaysView;
const marked = { mode: "office" as const, source: "self" as const, at: "2026-12-16T04:00:00Z", checkedOut: false };
const tea = (mine: boolean | null, open = true): Tea => ({ date: "2026-12-16", round: { id: "pm", at: "16:00", closesAt: "15:30", open, next: null }, mine, times: { am: "11:00", pm: "16:00" } });
const item = (id: string, extra: Partial<SnackRow> = {}): SnackRow => ({ id, name: id, note: "", orderedAt: null, votes: 0, mine: false, price: 20, section: null, veg: true, emoji: null, min: null, offToday: false, ...extra });
const snacks = (over: Partial<Snacks["today"]> = {}, shelf = [item("samosa"), item("chips"), item("katli", { min: 6, joined: 4 })]): Snacks => ({
  shelf, suggestions: [], canManage: false,
  today: { open: true, orderAt: "15:30", extendedBy: 0, ordered: false, popular: [], mine: null, backup: null, result: null, ...over },
});
const poll = (id: string, closesAt: string | null, voted = false, closed = false) =>
  ({ type: "poll", id, question: id, authorName: null, authorPic: null, closesAt, closed, total: null, options: [{ label: "A", votes: null, pct: null, mine: voted }], team: null, at: "2026-12-15T04:00:00Z", reactions: [], mine: false }) as unknown as FeedPost;
const event = (id: string, startsAt: string, extra: Record<string, unknown> = {}) =>
  ({ type: "event", id, title: id, body: "", category: "", startsAt, endsAt: null, location: "", going: 0, mine: false, cancelled: false, at: startsAt, ...extra }) as unknown as FeedPost;

describe("the day bar", () => {
  it("runs 8 am to 8 pm and clamps", () => {
    expect(barPct(8 * 60)).toBe(0);
    expect(barPct(14 * 60)).toBe(50);
    expect(barPct(22 * 60)).toBe(100);
    expect(barPct(7 * 60)).toBe(0);
  });
  it("writes times the board's way", () => {
    expect(shortClock(16 * 60)).toBe("4");
    expect(shortClock(15 * 60 + 30)).toBe("3:30");
  });
});

describe("labels under the day bar", () => {
  const at = (label: string, h: number, m = 0) => ({ label, minutes: h * 60 + m });
  it("Snack 3:30, Tea 4 and Poll 6 don't print over each other on a phone", () => {
    const [snack, teaMark, pollMark] = layoutMarks([at("Snack 3:30", 15, 30), at("Tea 4", 16), at("Poll 6", 18)], false);
    expect([snack.row, teaMark.row]).toEqual([0, 1]);
    expect(pollMark).toMatchObject({ row: 1, end: false });
  });
  it("a late label turns back from the edge; a crowd uses a third row", () => {
    expect(layoutMarks([at("Carrom finals 7:30", 19, 30)], false)[0].end).toBe(true);
    expect(layoutMarks([at("Snack 3:30", 15, 30), at("Tea 4", 16), at("Quiz 4", 16)], false).map((m) => m.row)).toEqual([0, 1, 2]);
  });
});

describe("today's things and what's left to do", () => {
  it("before you're marked, marking and today's poll are to do; snack, tea and events only show", () => {
    const items = homeItems({ days: view(), tea: tea(null), snacks: snacks(), posts: [poll("p1", "2026-12-16T12:30:00Z"), event("lunch", "2026-12-16T07:30:00Z")] });
    expect(items.map((i) => i.key)).toEqual(["mark", "lunch", "snack", "tea", "p1"]);
    expect(items.find((i) => i.key === "lunch")?.todo).toBe(false);
    expect(todoState(items)).toEqual({ left: 2, allDone: false });
  });
  it("in the office, tea and a snack are to do as well", () => {
    expect(todoState(homeItems({ days: view({ me: marked }), tea: tea(null), snacks: snacks(), posts: [poll("p1", "2026-12-16T12:30:00Z")] }))).toEqual({ left: 3, allDone: false });
  });
  it("all done once each is answered", () => {
    const items = homeItems({ days: view({ me: marked }), tea: tea(true), snacks: snacks({ mine: "samosa" }), posts: [poll("p1", "2026-12-16T12:30:00Z", true)] });
    expect(todoState(items)).toEqual({ left: 0, allDone: true });
    expect(items.find((i) => i.key === "mark")?.label).toBe("Marked");
  });
  it("a closed tea round you never answered and closed snack picks drop out", () => {
    const items = homeItems({ days: view({ me: marked }), tea: tea(null, false), snacks: snacks({ open: false }), posts: [] });
    expect(items.map((i) => i.key)).toEqual(["mark"]);
  });
  it("remote today drops tea and snacks (office only), unless already answered", () => {
    const remote = { ...marked, mode: "remote" as const };
    const open = homeItems({ days: view({ me: remote }), tea: tea(null), snacks: snacks(), posts: [] });
    expect(open.map((i) => i.key)).toEqual(["mark"]);
    expect(todoState(open)).toEqual({ left: 0, allDone: true });
    const answered = homeItems({ days: view({ me: remote }), tea: tea(true), snacks: snacks({ mine: "samosa" }), posts: [] });
    expect(answered.map((i) => i.key).sort()).toEqual(["mark", "snack", "tea"]);
  });
  it("nothing to mark on a day off, so nothing is to do", () => {
    const items = homeItems({ days: view({ days: [day("2026-12-16", { working: false })] }), posts: [] });
    expect(items).toEqual([]);
    expect(todoState(items).allDone).toBe(false);
  });
  it("tomorrow's poll isn't on today's bar", () => {
    expect(homeItems({ days: view({ me: marked }), posts: [poll("p2", "2026-12-17T12:30:00Z")] }).map((i) => i.key)).toEqual(["mark"]);
  });
});

describe("the poll and events on Home", () => {
  it("today's poll first, even after you voted; otherwise the next one you haven't answered", () => {
    expect(pollToShow([poll("later", "2026-12-20T12:00:00Z"), poll("today", "2026-12-16T12:00:00Z", true)], "2026-12-16")?.id).toBe("today");
    expect(pollToShow([poll("voted", "2026-12-18T12:00:00Z", true), poll("open", "2026-12-20T12:00:00Z")], "2026-12-16")?.id).toBe("open");
    expect(pollToShow([poll("closed", null, false, true)], "2026-12-16")).toBeNull();
  });
  it("the next event, and how many more tomorrow and this week", () => {
    const now = Date.parse("2026-12-16T05:00:00Z");
    const out = eventsAhead([event("a", "2026-12-16T07:30:00Z"), event("b", "2026-12-17T06:00:00Z"), event("c", "2026-12-17T10:00:00Z"), event("d", "2026-12-21T10:00:00Z"), event("x", "2026-12-18T10:00:00Z", { cancelled: true }), event("past", "2026-12-15T10:00:00Z")], "2026-12-16", now);
    expect(out.next && "id" in out.next ? out.next.id : null).toBe("a");
    expect(out).toMatchObject({ tomorrow: 2, week: 3 });
  });
});

describe("the snack sheet's short list", () => {
  it("your pick, then today's popular, then the menu's order, without items off today", () => {
    const s = snacks({ mine: "katli", popular: ["chips"] }, [item("samosa"), item("chips"), item("off", { offToday: true }), item("katli", { min: 6 })]);
    expect(topSnacks(s).map((x) => x.id)).toEqual(["katli", "chips", "samosa"]);
    expect(topSnacks(s, 2)).toHaveLength(2);
  });
});

describe("Request a fix from Home", () => {
  it("your last 3 fixable working days, newest first, across months", () => {
    const rows = [
      day("2026-11-30", { fixable: true }), day("2026-12-01", { fixable: true }), day("2026-12-02", { fixable: true, leave: "approved" }),
      day("2026-12-03", { fixable: true, closed: "Diwali" as never }), day("2026-12-04", { fixable: true }), day("2026-12-05", { fixable: true, working: false }), day("2026-12-07"),
    ];
    expect(recentFixDays(rows).map((d) => d.date)).toEqual(["2026-12-04", "2026-12-01", "2026-11-30"]);
  });
  it("suggests the other of office and remote", () => {
    expect(fixTarget("office")).toBe("remote");
    expect(fixTarget("remote")).toBe("office");
    expect(fixTarget(null)).toBe("office");
  });
});

describe("who just arrived", () => {
  it("nobody on the first look; the newcomer after", () => {
    expect(justArrived(null, ["Priya"])).toBeNull();
    expect(justArrived(["Priya"], ["Sana", "Priya"])).toBe("Sana");
    expect(justArrived(["Priya", "Sana"], ["Priya"])).toBeNull();
  });
});
