import { describe, expect, it } from "vitest";
import { dayMarks, dayPct, justFinished, leftText, moreEvents, moreEventsLine, progress, shortTime, todoItems, upNextItems } from "@/lib/up-next";

// Fixed times, so this runs the same on a weekday or a weekend. Today is Wed 16 Dec 2026, 11:02 IST.
const TODAY = "2026-12-16";
const NOW = Date.parse("2026-12-16T11:02:00+05:30");

describe("day bar positions", () => {
  it("runs 8 am to 8 pm", () => {
    expect(dayPct(8 * 60)).toBe(0);
    expect(dayPct(14 * 60)).toBe(50);
    expect(dayPct(20 * 60)).toBe(100);
  });
  it("clamps before 8 am and after 8 pm", () => {
    expect(dayPct(6 * 60)).toBe(0);
    expect(dayPct(23 * 60)).toBe(100);
  });
  it("says times the short way", () => {
    expect(shortTime(9 * 60 + 30)).toBe("9:30");
    expect(shortTime(16 * 60)).toBe("4");
    expect(shortTime(15 * 60 + 5)).toBe("3:05");
    expect(shortTime(12 * 60)).toBe("12");
  });
});

describe("dayMarks", () => {
  const all = { marked: false, snack: { cutoff: "15:30", picked: false }, tea: { at: "16:00", answered: false }, poll: { closesAt: "2026-12-16T18:00:00+05:30", voted: false } };

  it("puts Mark at 9:30, Snack at the cutoff, Tea at the round, Poll at its close, in time order", () => {
    const marks = dayMarks(all);
    expect(marks.map((m) => m.label)).toEqual(["Mark", "Snack 3:30", "Tea 4", "Poll 6"]);
    expect(marks.map((m) => m.pct)).toEqual([12.5, 62.5, 66.66666666666666, 83.33333333333334].map((p) => expect.closeTo(p, 5)));
  });
  it("alternates label rows so neighbours don't collide", () => {
    expect(dayMarks(all).map((m) => m.row)).toEqual([0, 1, 0, 1]);
  });
  it("fills a mark when it's done and says Marked once attendance is marked", () => {
    const marks = dayMarks({ ...all, marked: true, tea: { at: "16:00", answered: true } });
    expect(marks.map((m) => [m.label, m.done])).toEqual([["Marked", true], ["Snack 3:30", false], ["Tea 4", true], ["Poll 6", false]]);
  });
  it("leaves out what isn't there today", () => {
    expect(dayMarks({ marked: false, snack: null, tea: null, poll: null }).map((m) => m.label)).toEqual(["Mark"]);
    expect(dayMarks({ ...all, snack: null }).map((m) => [m.label, m.row])).toEqual([["Mark", 0], ["Tea 4", 1], ["Poll 6", 0]]);
  });
  it("sorts by time, so an 11:00 tea round comes before the 3:30 snack", () => {
    expect(dayMarks({ ...all, tea: { at: "11:00", answered: false } }).map((m) => m.label)).toEqual(["Mark", "Tea 11", "Snack 3:30", "Poll 6"]);
  });
});

describe("progress: what's left to do", () => {
  const none = { tea: null, polls: [], event: null, snack: null };
  const count = (s: Parameters<typeof todoItems>[0]) => progress(todoItems(s));
  it("counts the tea round, an unvoted poll, an unanswered event and an open snack without a pick", () => {
    expect(count({ tea: { id: "am", open: true, answered: false }, polls: [{ id: "p", voted: false }], event: { id: "e", going: false }, snack: { open: true, picked: false } })).toEqual({ left: 4, done: 0 });
  });
  it("counts answered things as done", () => {
    expect(count({ tea: { id: "am", open: true, answered: true }, polls: [{ id: "p", voted: true }], event: { id: "e", going: true }, snack: { open: true, picked: true } })).toEqual({ left: 0, done: 4 });
  });
  it("doesn't count what can't be answered any more", () => {
    expect(count({ ...none, tea: { id: "am", open: false, answered: false }, snack: { open: false, picked: false } })).toEqual({ left: 0, done: 0 });
  });
  it("is nothing when nothing is shown", () => expect(count(none)).toEqual({ left: 0, done: 0 }));
  it("gives each item an id", () => {
    expect(todoItems({ tea: { id: "pm", open: true, answered: false }, polls: [{ id: "p1", voted: true }], event: { id: "e1", going: false }, snack: { open: true, picked: false } }).map((i) => i.id))
      .toEqual(["tea:pm", "poll:p1", "event:e1", "snack"]);
  });
  it("reads as the header says", () => {
    expect(leftText(2)).toBe("2 to do");
    expect(leftText(0)).toBe("All done");
  });
});

describe("justFinished: celebrate the last answer only", () => {
  const items = (tea: boolean, going: boolean, eventId = "e1") => todoItems({ tea: { id: "pm", open: true, answered: tea }, polls: [], event: { id: eventId, going }, snack: null });
  it("fires when your answer takes the last shown item from waiting to answered", () => {
    expect(justFinished(items(true, false), items(true, true))).toBe(true);
  });
  it("never fires on first load, even at 0", () => {
    expect(justFinished(null, items(true, true))).toBe(false);
  });
  it("doesn't fire while things are still left, or when already at 0", () => {
    expect(justFinished(items(false, false), items(true, false))).toBe(false);
    expect(justFinished(items(true, true), items(true, true))).toBe(false);
  });
  it("doesn't fire when the last thing just closed unanswered", () => {
    const open = todoItems({ tea: { id: "pm", open: true, answered: false }, polls: [], event: null, snack: null });
    const closed = todoItems({ tea: { id: "pm", open: false, answered: false }, polls: [], event: null, snack: null });
    expect(justFinished(open, closed)).toBe(false);
  });
  it("doesn't fire when the shown event is swapped for one you'd already answered (time caught up on load, or it started)", () => {
    expect(justFinished(items(true, false, "started"), items(true, true, "next"))).toBe(false);
  });
  it("doesn't fire when an unanswered item simply disappears", () => {
    const withPoll = todoItems({ tea: { id: "pm", open: true, answered: true }, polls: [{ id: "p", voted: false }], event: null, snack: null });
    const without = todoItems({ tea: { id: "pm", open: true, answered: true }, polls: [], event: null, snack: null });
    expect(justFinished(withPoll, without)).toBe(false);
  });
});

type Ev = { id: string; startsAt: string; cancelled: boolean };
const ev = (id: string, date: string, time = "13:00", cancelled = false): Ev => ({ id, startsAt: `${date}T${time}:00+05:30`, cancelled });

describe("moreEvents", () => {
  it("counts tomorrow and the rest of this week (Mon to Sun), beyond the one shown", () => {
    const events = [ev("shown", "2026-12-16", "16:00"), ev("t1", "2026-12-17"), ev("t2", "2026-12-17", "17:00"), ev("w1", "2026-12-18"), ev("w2", "2026-12-20"), ev("later", "2026-12-16", "18:00")];
    expect(moreEvents(events, "shown", TODAY, NOW)).toEqual({ tomorrow: 2, week: 3 });
  });
  it("skips next week, the past, earlier today and cancelled events", () => {
    const events = [ev("next", "2026-12-21"), ev("past", "2026-12-15"), ev("gone", "2026-12-16", "10:00"), ev("off", "2026-12-18", "13:00", true)];
    expect(moreEvents(events, null, TODAY, NOW)).toEqual({ tomorrow: 0, week: 0 });
  });
  it("on a Sunday, tomorrow is Monday and the week has nothing left", () => {
    const sun = "2026-12-20", now = Date.parse("2026-12-20T09:00:00+05:30");
    expect(moreEvents([ev("mon", "2026-12-21"), ev("tue", "2026-12-22")], null, sun, now)).toEqual({ tomorrow: 1, week: 0 });
  });
});

describe("moreEventsLine", () => {
  it("says both", () => expect(moreEventsLine({ tomorrow: 2, week: 6 })).toBe("2 more events tomorrow, 6 this week"));
  it("says only the week when tomorrow has none", () => expect(moreEventsLine({ tomorrow: 0, week: 3 })).toBe("3 more events this week"));
  it("says only tomorrow when the week has none", () => expect(moreEventsLine({ tomorrow: 2, week: 0 })).toBe("2 more events tomorrow"));
  it("says one event in the singular", () => {
    expect(moreEventsLine({ tomorrow: 1, week: 0 })).toBe("1 more event tomorrow");
    expect(moreEventsLine({ tomorrow: 0, week: 1 })).toBe("1 more event this week");
    expect(moreEventsLine({ tomorrow: 1, week: 1 })).toBe("1 more event tomorrow, 1 this week");
  });
  it("hides when there are none", () => expect(moreEventsLine({ tomorrow: 0, week: 0 })).toBeNull());
});

describe("upNextItems", () => {
  const poll = (id: string, voted: boolean, closed = false) => ({ type: "poll" as const, id, closed, closesAt: null, options: [{ mine: voted }, { mine: false }] });
  const event = (id: string, startsAt: string, cancelled = false) => ({ type: "event" as const, id, startsAt, cancelled, mine: false });

  it("shows the first open poll you haven't voted in", () => {
    const { polls } = upNextItems([poll("a", true), poll("b", false), poll("c", false), poll("d", false, true)] as never, TODAY, NOW, []);
    expect(polls.map((p) => p.id)).toEqual(["b"]);
  });
  it("keeps a poll you voted in on this page, so its results show in place", () => {
    const { polls } = upNextItems([poll("a", true), poll("b", false)] as never, TODAY, NOW, ["a"]);
    expect(polls.map((p) => p.id)).toEqual(["a"]);
  });
  it("shows the next event that hasn't started and isn't cancelled", () => {
    const { event: next } = upNextItems([event("x", "2026-12-18T10:00:00+05:30"), event("y", "2026-12-17T10:00:00+05:30"), event("z", "2026-12-16T10:00:00+05:30"), event("c", "2026-12-16T12:00:00+05:30", true)] as never, TODAY, NOW, []);
    expect(next?.id).toBe("y");
  });
});
