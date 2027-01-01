import { describe, expect, it } from "vitest";
import { addMonths, ampm, isDefaultTimes, monthCells, shiftTime, timelineX, timesErrors, untilText } from "@/lib/office";
import { DEFAULT_SNACK_TIMES as T, endedToday, extendFloor } from "@/lib/snacks-rules";

describe("office clock helpers", () => {
  it("writes times the board's way", () => {
    expect(ampm("11:00")).toBe("11:00 am");
    expect(ampm("15:30")).toBe("3:30 pm");
    expect(ampm("12:05")).toBe("12:05 pm");
    expect(ampm("00:15")).toBe("12:15 am");
  });
  it("steps by minutes and stays between 6 am and 10 pm", () => {
    expect(shiftTime("11:00", 15)).toBe("11:15");
    expect(shiftTime("11:00", -15)).toBe("10:45");
    expect(shiftTime("06:00", -15)).toBe("06:00");
    expect(shiftTime("21:50", 15)).toBe("22:00");
  });
  it("places times on the 9 am–7 pm timeline", () => {
    expect(timelineX("09:00")).toBe(0);
    expect(timelineX("14:00")).toBe(50);
    expect(timelineX("19:00")).toBe(100);
    expect(timelineX("07:00")).toBe(0);
    expect(timelineX("21:00")).toBe(100);
  });
  it("counts down to a time and stops once it has passed", () => {
    expect(untilText("15:30", "13:02")).toBe("2h 28m");
    expect(untilText("15:30", "14:45")).toBe("45m");
    expect(untilText("15:30", "15:30")).toBeNull();
    expect(untilText("15:30", "16:00")).toBeNull();
  });
  it("knows the defaults", () => {
    expect(isDefaultTimes(T)).toBe(true);
    expect(isDefaultTimes({ ...T, amAt: "11:15" })).toBe(false);
  });
});

describe("times errors", () => {
  it("has none for the defaults", () => expect(timesErrors(T).messages).toEqual([]));
  it("flags answers closing at or after their round", () => {
    const e = timesErrors({ ...T, amClose: T.amAt });
    expect(e.bad.amClose).toBe(true);
    expect(e.messages).toEqual(["Answers must close before the round."]);
    expect(timesErrors({ ...T, pmClose: "16:30" }).bad.pmClose).toBe(true);
  });
  it("flags morning tea after afternoon answers close", () => {
    const e = timesErrors({ ...T, amAt: "15:45", amClose: "15:40" });
    expect(e.bad.amAt).toBe(true);
    expect(e.bad.pmClose).toBe(true);
    expect(e.messages).toContain("Morning tea must be before afternoon answers close.");
  });
});

describe("ended rounds and extending the order", () => {
  it("ends a round once its time has come, and the order once it is placed", () => {
    expect(endedToday(T, "10:59", false)).toEqual({ am: false, pm: false, order: false });
    expect(endedToday(T, T.amAt, false)).toEqual({ am: true, pm: false, order: false });
    expect(endedToday(T, "17:00", true)).toEqual({ am: true, pm: true, order: true });
  });
  it("needs a typed cut-off later than both the current one and now", () => {
    expect(extendFloor("15:30", "13:00", "16:00")).toBeNull();
    expect(extendFloor("15:30", "13:00", "15:30")).toBe("15:30");
    expect(extendFloor("15:30", "16:10", "16:00")).toBe("16:10");
    expect(extendFloor("15:30", "16:10", "16:30")).toBeNull();
  });
});

describe("month calendar", () => {
  it("starts on Monday with blanks before the 1st", () => {
    const cells = monthCells("2027-01", "2027-01-05");
    // 1 Jan 2027 is a Friday: four blanks.
    expect(cells.slice(0, 4)).toEqual([null, null, null, null]);
    expect(cells[4]).toMatchObject({ date: "2027-01-01", day: 1, weekend: false, past: true, today: false });
    expect(cells[5]).toMatchObject({ date: "2027-01-02", weekend: true });
    expect(cells.find((c) => c?.today)?.date).toBe("2027-01-05");
    expect(cells.filter(Boolean)).toHaveLength(31);
  });
  it("handles February and leap years", () => {
    expect(monthCells("2028-02", "2028-01-01").filter(Boolean)).toHaveLength(29);
    expect(monthCells("2027-02", "2027-01-01").filter(Boolean)).toHaveLength(28);
  });
  it("moves across years", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
  });
});
