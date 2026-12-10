import { describe, expect, it } from "vitest";
import { currentRound, DEFAULT_SNACK_TIMES as T, extendCutoff, istClock, pickCounts, pickOpen, teaToShow, validTimes } from "@/lib/snacks-rules";

// IST is UTC+5:30, so 10:44 IST is 05:14 UTC.
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 10, 18, h, m) - 5.5 * 3600_000);
};

describe("tea rounds", () => {
  it("reads the clock in office time", () => expect(istClock(at("10:44"))).toBe("10:44"));
  it("is the morning round until 11:00, open until 10:45", () => {
    expect(currentRound(at("10:44"), T)).toEqual({ id: "am", at: "11:00", closesAt: "10:45", open: true, next: "pm" });
    expect(currentRound(at("10:46"), T)).toMatchObject({ id: "am", open: false, next: "pm" });
  });
  it("is the afternoon round until 4 PM, open until 3:30", () => {
    expect(currentRound(at("11:30"), T)).toEqual({ id: "pm", at: "16:00", closesAt: "15:30", open: true, next: null });
    expect(currentRound(at("15:31"), T)).toMatchObject({ id: "pm", open: false });
  });
  it("has no more tea after the afternoon round", () => expect(currentRound(at("16:30"), T)).toBeNull());
});

describe("snack picks", () => {
  it("are open until the order time, and not once today's order is placed", () => {
    expect(pickOpen(at("15:29"), T, false)).toBe(true);
    expect(pickOpen(at("15:30"), T, false)).toBe(false);
    expect(pickOpen(at("09:00"), T, true)).toBe(false);
  });
  it("extends today's cutoff from whichever is later: current cutoff or current time", () => {
    expect(extendCutoff("15:30", at("15:10"), 30)).toBe("16:00");
    expect(extendCutoff("15:30", at("15:45"), 30)).toBe("16:15");
    expect(extendCutoff("23:40", at("23:40"), 30)).toBe("23:59");
  });
  it("count one pick per person", () =>
    expect(pickCounts([{ itemId: "a", voterRef: "1" }, { itemId: "a", voterRef: "2" }, { itemId: "b", voterRef: "3" }], ["a", "b", "c"])).toEqual({ a: 2, b: 1, c: 0 }));
});

describe("validTimes", () => {
  it("needs HH:MM times with each round's answers closing before it", () => {
    expect(validTimes(T)).toBe(true);
    expect(validTimes({ ...T, amClose: "11:00" })).toBe(false);
    expect(validTimes({ ...T, orderAt: "9am" })).toBe(false);
  });
  it("keeps the morning round before the afternoon round's answers close", () => {
    // Swapped rounds would leave the afternoon round unreachable all day.
    expect(validTimes({ ...T, amAt: "16:00", amClose: "15:45", pmAt: "11:00", pmClose: "10:30" })).toBe(false);
    // An afternoon round whose answers close before the morning round ends could never be answered.
    expect(validTimes({ ...T, amAt: "11:00", amClose: "10:45", pmAt: "11:30", pmClose: "10:00" })).toBe(false);
    expect(validTimes({ ...T, amAt: "11:00", amClose: "10:45", pmAt: "11:30", pmClose: "11:00" })).toBe(true);
  });
});

describe("teaToShow", () => {
  it("shows tea on Home only while there's a round today and you're checked in", () => {
    expect(teaToShow({ round: { id: "am" } }, true)).toBe(true);
    expect(teaToShow({ round: null }, true)).toBe(false);
    expect(teaToShow({ round: { id: "pm" } }, false)).toBe(false);
    expect(teaToShow(undefined, true)).toBe(false);
  });
});
