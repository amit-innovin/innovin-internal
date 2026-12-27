import { describe, expect, it } from "vitest";
import { alsoAway, zohoMatches } from "@/lib/review";
import type { AwayRow } from "@/lib/types";

const away = (o: Partial<AwayRow>): AwayRow => ({
  id: "a", email: "x@innovinlabs.com", type: "leave", leaveType: "cl", halfDay: false, days: 1,
  startDate: "2026-12-10", endDate: "2026-12-10", reason: "", status: "approved", submitterRef: "r",
  decidedBy: null, decidedAt: null, createdAt: "2026-12-01T00:00:00Z", ...o,
});

describe("zohoMatches", () => {
  it("reads Present as a match for an office fix", () => {
    expect(zohoMatches("Present", null, "office")).toEqual({ status: "Present", matches: true });
  });
  it("reads Absent as not matching an office fix", () => {
    expect(zohoMatches("Absent", null, "office")).toEqual({ status: "Absent", matches: false });
  });
  it("counts a check-in as present when Zoho gives no word", () => {
    expect(zohoMatches(null, "09:40", "office")).toEqual({ status: "Checked in", matches: true });
  });
  it("matches a remote fix when Zoho says work from home", () => {
    expect(zohoMatches("Work From Home", null, "remote")?.matches).toBe(true);
    expect(zohoMatches("Work From Home", null, "office")?.matches).toBe(false);
  });
  it("gives nothing when Zoho has nothing for the day", () => {
    expect(zohoMatches("", null, "office")).toBeNull();
  });
});

describe("alsoAway", () => {
  const nameOf = (e: string) => e.split("@")[0];
  const req = { id: "me", email: "me@innovinlabs.com", startDate: "2026-12-10", endDate: "2026-12-11" };
  it("names others away on any of the same days, once each", () => {
    const rows = [
      away({ id: "1", email: "joel@innovinlabs.com", startDate: "2026-12-11", endDate: "2026-12-14" }),
      away({ id: "2", email: "joel@innovinlabs.com", startDate: "2026-12-10", endDate: "2026-12-10", status: "pending" }),
      away({ id: "3", email: "ana@innovinlabs.com" }),
    ];
    expect(alsoAway(req, rows, nameOf)).toEqual(["ana", "joel"]);
  });
  it("leaves out the person, the request itself, WFH, cancelled and other days", () => {
    const rows = [
      away({ id: "me", email: "other@innovinlabs.com" }),
      away({ id: "4", email: "me@innovinlabs.com" }),
      away({ id: "5", email: "wfh@innovinlabs.com", type: "wfh" }),
      away({ id: "6", email: "gone@innovinlabs.com", status: "cancelled" }),
      away({ id: "7", email: "later@innovinlabs.com", startDate: "2026-12-12", endDate: "2026-12-12" }),
    ];
    expect(alsoAway(req, rows, nameOf)).toEqual([]);
  });
});
