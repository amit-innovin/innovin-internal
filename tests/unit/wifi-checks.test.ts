import { describe, expect, it } from "vitest";
import type { WifiCheckRow, WifiRow } from "@/lib/types";
import { isSlowCheck, istDayOf, istDayStart, istHourOf, median, officeToday, patterns } from "@/lib/wifi-checks";
import { canReplyWifi, statusAfterReply } from "@/lib/wifi-rules";

// 10:15 am IST on 22 Dec 2026 is 04:45 UTC.
const at = (day: string, hh: number, mm = 0) => new Date(Date.parse(`${day}T00:00:00Z`) - 5.5 * 3_600_000 + (hh * 60 + mm) * 60_000).toISOString();
let n = 0;
const check = (p: Partial<WifiCheckRow>): WifiCheckRow => ({ id: `c${++n}`, email: "a@innovinlabs.com", createdAt: at("2026-12-22", 10), downMbps: 80, upMbps: 30, delayMs: 20, area: "Desk area", reportId: null, ...p });
const report = (p: Partial<WifiRow>): WifiRow => ({ id: `r${++n}`, quality: "poor", note: "", downMbps: 12, upMbps: 3, createdAt: at("2026-12-22", 15), area: "Meeting room", ...p });

describe("office time helpers", () => {
  it("reads hours and days in IST, and finds when an IST day starts", () => {
    expect(istHourOf(at("2026-12-22", 10, 15))).toBe(10);
    expect(istHourOf("2026-12-21T19:00:00.000Z")).toBe(0);
    expect(istDayOf("2026-12-21T19:00:00.000Z")).toBe("2026-12-22");
    expect(istDayStart("2026-12-22")).toBe("2026-12-21T18:30:00.000Z");
  });
});

describe("median and slow checks", () => {
  it("takes the middle value, or the mean of the middle two", () => {
    expect(median([])).toBeNull();
    expect(median([40, 10, 30])).toBe(30);
    expect(median([10, 20, 31, 90])).toBe(25.5);
  });
  it("calls a check slow under 30 Mbps or over 600 ms", () => {
    expect(isSlowCheck({ downMbps: 29.9, delayMs: 10 })).toBe(true);
    expect(isSlowCheck({ downMbps: 80, delayMs: 700 })).toBe(true);
    expect(isSlowCheck({ downMbps: 30, delayMs: null })).toBe(false);
  });
});

describe("officeToday", () => {
  it("gives every area its median, check count and slow count, with no names", () => {
    const out = officeToday([check({ downMbps: 90 }), check({ downMbps: 70 }), check({ area: "Meeting room", downMbps: 18 }), check({ area: null, downMbps: 5 })]);
    expect(out.map((a) => a.area)).toEqual(["Desk area", "Meeting room", "Pantry", "Balcony"]);
    expect(out[0]).toEqual({ area: "Desk area", median: 80, checks: 2, slow: 0 });
    expect(out[1]).toEqual({ area: "Meeting room", median: 18, checks: 1, slow: 1 });
    expect(out[2]).toEqual({ area: "Pantry", median: null, checks: 0, slow: 0 });
    expect(JSON.stringify(out)).not.toContain("@");
  });
});

describe("patterns", () => {
  it("fills a 4 × 10 grid with medians, counts, slow reports and slow days", () => {
    const p = patterns([
      check({ area: "Meeting room", createdAt: at("2026-12-21", 15, 10), downMbps: 20 }),
      check({ area: "Meeting room", createdAt: at("2026-12-21", 15, 40), downMbps: 24 }),
      check({ area: "Meeting room", createdAt: at("2026-12-22", 15, 5), downMbps: 60 }),
      check({ area: "Desk area", createdAt: at("2026-12-22", 9, 30), downMbps: 85 }),
      check({ area: "Desk area", createdAt: at("2026-12-22", 20, 0), downMbps: 85 }), // after 7 pm: not in the grid
      check({ area: null, createdAt: at("2026-12-22", 15, 0), downMbps: 5 }), // no area: not in the grid
    ], [report({}), report({ quality: "good" }), report({ area: "Pantry" })]);
    expect(p.areas).toEqual(["Desk area", "Meeting room", "Pantry", "Balcony"]);
    expect(p.hours).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    const meeting3pm = p.cells[1][6];
    expect(meeting3pm).toEqual({ median: 24, checks: 3, slowChecks: 2, slowReports: 1, slowDays: 1, days: 2 });
    expect(p.cells[0][0]).toMatchObject({ median: 85, checks: 1, slowDays: 0, days: 1 });
    expect(p.cells[2][6]).toMatchObject({ median: null, checks: 0, slowReports: 1 });
    expect(p.cells.flat().reduce((s, c) => s + c.checks, 0)).toBe(4);
  });
});

describe("replies", () => {
  it("can be sent once a report is acknowledged, fixed or followed up", () => {
    expect(canReplyWifi({ status: "new", followUp: null })).toBe(false);
    expect(canReplyWifi({ status: "new", followUp: "Is it still slow?" })).toBe(true);
    expect(canReplyWifi({ status: "ack" })).toBe(true);
    expect(canReplyWifi({ status: "fixed" })).toBe(true);
    expect(canReplyWifi({ status: null, followUp: "x" })).toBe(false);
  });
  it("reopens only a fixed report, and only on still slow", () => {
    expect(statusAfterReply("fixed", "still")).toBe("new");
    expect(statusAfterReply("fixed", "better")).toBe("fixed");
    expect(statusAfterReply("ack", "still")).toBe("ack");
  });
});
