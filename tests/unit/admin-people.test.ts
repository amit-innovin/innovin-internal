import { describe, expect, it } from "vitest";
import {
  birthdayInput, dayKind, fixBlock, lastWorkday, modeWord, offsetInput, progressTag, snapStep, waitingDays, zohoDiffers, zohoMode, zohoWord,
} from "@/lib/admin-people";

describe("admin people (board: AdminPeople)", () => {
  it("reads a cell: closed and future before any mark", () => {
    expect(dayKind({ closed: "Sunday", future: false }, "office")).toBe("closed");
    expect(dayKind({ closed: null, future: true }, undefined)).toBe("future");
    expect(dayKind({ closed: null, future: false }, "remote")).toBe("remote");
    expect(dayKind({ closed: null, future: false }, undefined)).toBe("none");
    expect(modeWord(null)).toBe("Not marked");
    expect(modeWord("office")).toBe("Office");
  });

  it("says why a day can't be fixed, in the board's words", () => {
    expect(fixBlock("closed", "Office closed: Maintenance")).toBe("Office closed: Maintenance.");
    expect(fixBlock("closed", "Christmas")).toBe("Office closed: Christmas.");
    expect(fixBlock("future", null)).toBe("You can’t mark a future day.");
    expect(fixBlock("leave", null)).toBe("That day is leave from Zoho People. It can only change there.");
    expect(fixBlock("none", null)).toBe("");
    expect(fixBlock("office", null)).toBe("");
  });

  it("compares Zoho People's attendance with the app", () => {
    expect(zohoWord("Present", null)).toBe("Present");
    expect(zohoWord("", "09:42")).toBe("Present");
    expect(zohoWord("Absent", null)).toBe("Absent");
    expect(zohoWord("Casual Leave", null)).toBe("Leave");
    expect(zohoWord("Weekend", null)).toBeNull();
    expect(zohoDiffers("Present", null)).toBe(true);
    expect(zohoDiffers("Present", "remote")).toBe(false);
    expect(zohoDiffers("Absent", "office")).toBe(true);
    expect(zohoDiffers("Absent", null)).toBe(false);
    expect(zohoDiffers("Leave", "leave")).toBe(false);
    expect(zohoDiffers(null, "office")).toBe(false);
    expect(zohoMode("Present")).toBe("office");
    expect(zohoMode("Absent")).toBe("none");
    expect(zohoMode("Leave")).toBeNull();
  });

  it("tags progress against the target, green once it's met", () => {
    expect(progressTag(5, 8, false)).toMatchObject({ text: "5/8", bg: "#EEF3F8" });
    expect(progressTag(8, 8, false)).toMatchObject({ text: "8/8", bg: "#CDEBD6" });
    expect(progressTag(3, 8, true)).toMatchObject({ text: "3d", bg: "#EBEEF4" });
    expect(progressTag(2, null, false).text).toBe("2d");
  });

  it("counts whole waiting days, late from 2", () => {
    const now = Date.parse("2026-12-28T10:00:00Z");
    expect(waitingDays("2026-12-28T04:00:00Z", now)).toEqual({ text: "waiting under 1 d", late: false });
    expect(waitingDays("2026-12-26T09:00:00Z", now)).toEqual({ text: "waiting 2 d", late: true });
  });

  it("steps snapshots by half days within 0–365", () => {
    expect(snapStep(2, 1)).toBe(2.5);
    expect(snapStep(0, -1)).toBe(0);
    expect(snapStep(undefined, 1)).toBe(0.5);
    expect(snapStep(365, 1)).toBe(365);
  });

  it("checks birthdays and the steps offset", () => {
    expect(birthdayInput("14", "3")).toEqual({ ok: true, value: "03-14" });
    expect(birthdayInput("", "")).toEqual({ ok: true, value: null });
    expect(birthdayInput("14", "")).toEqual({ ok: false, error: "Pick both a day and a month, or clear both." });
    expect(birthdayInput("31", "4")).toEqual({ ok: false, error: "April doesn’t have 31 days." });
    expect(offsetInput("120")).toBe(120);
    expect(offsetInput("1.5")).toBeNull();
    expect(offsetInput("10001")).toBeNull();
    expect(offsetInput("")).toBeNull();
  });

  it("opens Fix a day on the last working day before today", () => {
    const days = [
      { date: "2026-12-24", closed: null }, { date: "2026-12-25", closed: "Christmas" }, { date: "2026-12-26", closed: null },
      { date: "2026-12-27", closed: "Sunday" }, { date: "2026-12-28", closed: null },
    ];
    expect(lastWorkday(days, "2026-12-28")).toBe("2026-12-26");
    expect(lastWorkday(days, "2026-12-24")).toBeNull();
  });
});
