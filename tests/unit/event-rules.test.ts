import { describe, expect, it } from "vitest";
import { byDay, clashWith, countdown, daysFrom, eventEnd, googleCalendarLink, lengthLabel, overlapMinutes, overlaps, validEnd, weekStart } from "@/lib/event-rules";

const at = (day: string, hm: string) => new Date(`${day}T${hm}:00+05:30`).toISOString();
const ev = (id: string, day: string, from: string, to?: string): { id: string; startsAt: string; endsAt: string | null; cancelled?: boolean } => ({ id, startsAt: at(day, from), endsAt: to ? at(day, to) : null });

describe("event rules", () => {
  it("counts an event without an end as an hour long", () => {
    expect(eventEnd(ev("a", "2026-12-18", "13:00"))).toBe(at("2026-12-18", "14:00"));
    expect(eventEnd(ev("a", "2026-12-18", "13:00", "14:30"))).toBe(at("2026-12-18", "14:30"));
    expect(lengthLabel(ev("a", "2026-12-18", "13:00", "14:30"))).toBe("1.5 h");
    expect(lengthLabel(ev("a", "2026-12-18", "13:00", "13:45"))).toBe("45 min");
  });

  it("accepts an end after the start and within 16 hours", () => {
    expect(validEnd(at("2026-12-18", "13:00"), at("2026-12-18", "14:00"))).toBe(true);
    expect(validEnd(at("2026-12-18", "13:00"), at("2026-12-18", "13:00"))).toBe(false);
    expect(validEnd(at("2026-12-18", "13:00"), at("2026-12-18", "12:00"))).toBe(false);
    expect(validEnd(at("2026-12-18", "06:00"), at("2026-12-18", "23:00"))).toBe(false);
  });

  it("finds overlaps, not back-to-back events, and skips cancelled ones", () => {
    const lunch = ev("lunch", "2026-12-18", "13:00", "14:30");
    const talk = ev("talk", "2026-12-18", "14:00", "15:00");
    const carrom = ev("carrom", "2026-12-18", "14:30", "15:30");
    expect(overlaps(lunch, talk)).toBe(true);
    expect(overlaps(lunch, carrom)).toBe(false);
    expect(overlapMinutes(lunch, talk)).toBe(30);
    expect(clashWith(talk, [lunch, carrom])?.id).toBe("lunch");
    expect(clashWith(talk, [{ ...lunch, cancelled: true }])).toBeNull();
    expect(clashWith(lunch, [lunch])).toBeNull();
  });

  it("groups by IST day, soonest first or latest first, by time within a day", () => {
    const late = ev("late", "2026-12-18", "23:30");
    const early = ev("early", "2026-12-18", "09:00");
    const next = ev("next", "2026-12-19", "10:00");
    expect(byDay([next, late, early]).map((g) => [g.day, g.items.map((e) => e.id)])).toEqual([["2026-12-18", ["early", "late"]], ["2026-12-19", ["next"]]]);
    expect(byDay([early, next], "desc").map((g) => g.day)).toEqual(["2026-12-19", "2026-12-18"]);
  });

  it("walks days and weeks", () => {
    expect(daysFrom("2026-12-30", 3)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(weekStart("2026-12-15")).toBe("2026-12-14");
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });

  it("counts down to the start, then says it's on, then ended", () => {
    const e = ev("x", "2026-12-18", "13:00", "14:30");
    expect(countdown(e, Date.parse(at("2026-12-18", "12:30")))).toBe("In 30 min");
    expect(countdown(e, Date.parse(at("2026-12-18", "09:00")))).toBe("In 4 h");
    expect(countdown(e, Date.parse(at("2026-12-17", "18:00")))).toBe("Tomorrow");
    expect(countdown(e, Date.parse(at("2026-12-15", "18:00")))).toBe("In 3 days");
    expect(countdown(e, Date.parse(at("2026-12-18", "13:10")))).toBe("Happening now");
    expect(countdown(e, Date.parse(at("2026-12-18", "14:30")))).toBe("Ended");
  });

  it("builds a Google Calendar link with the event's times", () => {
    const link = new URL(googleCalendarLink({ title: "Year-end lunch", body: "Buffet", location: "Terrace", startsAt: at("2026-12-18", "13:00"), endsAt: at("2026-12-18", "14:30") }, "https://x.test/feed/events/1"));
    expect(link.searchParams.get("dates")).toBe("20261218T073000Z/20261218T090000Z");
    expect(link.searchParams.get("text")).toBe("Year-end lunch");
    expect(link.searchParams.get("details")).toContain("https://x.test/feed/events/1");
  });
});
