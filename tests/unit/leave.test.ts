import { describe, expect, it } from "vitest";
import { summarize } from "@/lib/leave-data";
import type { AwayRow } from "@/lib/types";
import {
  canAvailEarned,
  completedMonths,
  displayBalances,
  earnedAccrued,
  flexibleEntitlement,
  holidaysFor,
  isWorkingDay,
  leaveCost,
  leaveLedger,
  leaveWorkingDays,
  needsApproval,
  nonWorkingReason,
  workingDaysInMonth,
} from "@/lib/leave";

describe("working days", () => {
  it("treats Sunday and the 2nd and 4th Saturday as non-working", () => {
    // Sep 2026: Saturdays fall on 5, 12, 19, 26 — the 2nd (12th) and 4th (26th) are off.
    expect(isWorkingDay("2026-09-05")).toBe(true); // 1st Saturday
    expect(isWorkingDay("2026-09-12")).toBe(false); // 2nd Saturday
    expect(isWorkingDay("2026-09-19")).toBe(true); // 3rd Saturday
    expect(isWorkingDay("2026-09-26")).toBe(false); // 4th Saturday
    expect(isWorkingDay("2026-09-06")).toBe(false); // Sunday
    expect(isWorkingDay("2026-09-07")).toBe(true); // Monday
  });

  it("treats declared holidays as non-working, even on a working weekday", () => {
    expect(isWorkingDay("2026-01-26")).toBe(false); // Republic Day, a Monday
    expect(isWorkingDay("2026-08-26")).toBe(false); // Onam, a Wednesday
    expect(nonWorkingReason("2026-01-26")).toBe("Republic Day");
    expect(nonWorkingReason("2026-09-06")).toBe("Sunday");
    expect(nonWorkingReason("2026-09-12")).toBe("2nd Saturday");
    expect(nonWorkingReason("2026-09-26")).toBe("4th Saturday");
    expect(nonWorkingReason("2026-09-07")).toBeNull();
  });

  // The official Innovin Labs Holiday List 2026, dates and weekdays as published.
  it("matches the declared holiday list for 2026 and has nothing for unknown years", () => {
    expect(holidaysFor(2026)).toEqual({
      "2026-01-26": "Republic Day",
      "2026-03-20": "Ramzan",
      "2026-04-15": "Vishu",
      "2026-05-01": "May Day",
      "2026-08-15": "Independence Day",
      "2026-08-26": "Onam",
      "2026-10-02": "Gandhi Jayanthi",
      "2026-10-20": "Mahanavami",
      "2026-11-08": "Deepavali",
      "2026-12-25": "Christmas",
    });
    expect(holidaysFor(2030)).toEqual({});
  });

  it("gives a day off for nine of the ten holidays — Deepavali 2026 is a Sunday", () => {
    const dates = Object.keys(holidaysFor(2026));
    expect(dates.filter((d) => nonWorkingReason(d) !== "Sunday" && nonWorkingReason(d) !== null)).toHaveLength(10);
    // Deepavali is reported by name even though the Sunday would have been off anyway.
    expect(nonWorkingReason("2026-11-08")).toBe("Deepavali");
    // Independence Day is a 3rd Saturday, which is a working day — so it is a real day off.
    expect(nonWorkingReason("2026-08-15")).toBe("Independence Day");
    expect(workingDaysInMonth(2026, 11)).toBe(23); // unchanged by a Sunday holiday
  });

  // The 2026 tracker writes "Total working days- N" on each month sheet; these are those
  // figures, and they're what makes the Sunday + 2nd/4th Saturday + holiday rule trustworthy.
  it("reproduces the monthly working-day totals from the tracker", () => {
    expect(workingDaysInMonth(2026, 2)).toBe(22); // Feb
    expect(workingDaysInMonth(2026, 3)).toBe(23); // Mar (Ramzan)
    expect(workingDaysInMonth(2026, 4)).toBe(23); // Apr (Vishu)
    expect(workingDaysInMonth(2026, 5)).toBe(23); // May (May Day)
    expect(workingDaysInMonth(2026, 6)).toBe(24); // Jun
    expect(workingDaysInMonth(2026, 7)).toBe(25); // Jul
    expect(workingDaysInMonth(2026, 8)).toBe(22); // Aug (Independence Day + Onam)
    expect(workingDaysInMonth(2026, 9)).toBe(24); // Sep
  });
});

describe("leave cost", () => {
  it("counts only working days across a range", () => {
    // Mon 7 Sep → Mon 14 Sep: Sun 13 and 2nd Sat 12 are free, so 6 working days.
    expect(leaveWorkingDays("2026-09-07", "2026-09-14")).toBe(6);
    expect(leaveWorkingDays("2026-09-07", "2026-09-07")).toBe(1);
  });

  it("charges nothing for a range made entirely of non-working days", () => {
    expect(leaveWorkingDays("2026-09-12", "2026-09-13")).toBe(0); // 2nd Sat + Sunday
  });

  it("skips a holiday inside the range", () => {
    // Thu 19 Mar → Mon 23 Mar: Ramzan (20th) and Sunday (22nd) are free; 21st is a 3rd Saturday.
    expect(leaveWorkingDays("2026-03-19", "2026-03-23")).toBe(3);
  });

  it("returns 0 when the range is inverted", () => {
    expect(leaveWorkingDays("2026-09-10", "2026-09-07")).toBe(0);
  });

  it("charges a half day only for a single working day", () => {
    expect(leaveCost("2026-09-07", "2026-09-07", true)).toBe(0.5);
    expect(leaveCost("2026-09-07", "2026-09-08", true)).toBe(0); // not a single day
    expect(leaveCost("2026-09-06", "2026-09-06", true)).toBe(0); // Sunday
    expect(leaveCost("2026-09-07", "2026-09-08")).toBe(2);
  });
});

describe("earned leave", () => {
  it("counts only completed calendar months", () => {
    expect(completedMonths("2026-01-15", "2026-02-14")).toBe(0);
    expect(completedMonths("2026-01-15", "2026-02-15")).toBe(1);
    expect(completedMonths("2026-01-15", "2026-12-15")).toBe(11);
    expect(completedMonths("2025-01-15", "2026-01-15")).toBe(12);
    expect(completedMonths("2026-05-01", "2026-01-01")).toBe(0); // future joiner
  });

  it("accrues 1.25 days per completed month", () => {
    expect(earnedAccrued("2026-01-01", "2026-07-01")).toBe(7.5); // 6 months — matches "EL 26" in the tracker
    expect(earnedAccrued("2026-01-01", "2027-01-01")).toBe(15);
  });

  it("cannot be availed until a year of continuous service", () => {
    expect(canAvailEarned("2026-01-15", "2026-12-31")).toBe(false);
    expect(canAvailEarned("2026-01-15", "2027-01-15")).toBe(true);
  });
});

describe("flexible leave pro-rating", () => {
  it("gives the full entitlement to anyone who joined before the year", () => {
    expect(flexibleEntitlement("2024-06-01", 2026)).toBe(2);
    expect(flexibleEntitlement(null, 2026)).toBe(2);
  });

  it("pro-rates mid-year joiners and gives nothing before joining", () => {
    expect(flexibleEntitlement("2026-01-01", 2026)).toBe(2); // 12/12
    expect(flexibleEntitlement("2026-07-01", 2026)).toBe(1); // 6/12
    expect(flexibleEntitlement("2026-10-01", 2026)).toBe(0.5); // 3/12 → half-day steps
    expect(flexibleEntitlement("2027-02-01", 2026)).toBe(0);
  });
});

describe("ledger", () => {
  it("separates used, pending and remaining per type and ignores rejected and cancelled rows", () => {
    const ledger = leaveLedger({
      entitlement: { cl: 8, sl: 6, fl: 2, el: 15 },
      requests: [
        { type: "cl", days: 2, status: "approved" },
        { type: "cl", days: 1, status: "pending" },
        { type: "cl", days: 3, status: "rejected" },
        { type: "cl", days: 4, status: "cancelled" },
        { type: "sl", days: 1, status: "approved" },
        { type: "sl", days: 2, status: "cancelled" },
      ],
    });
    const cl = ledger.find((l) => l.type === "cl")!;
    expect(cl).toMatchObject({ entitled: 8, used: 2, pending: 1, remaining: 6 });
    expect(ledger.find((l) => l.type === "sl")).toMatchObject({ used: 1, remaining: 5 });
    expect(ledger.find((l) => l.type === "fl")).toMatchObject({ used: 0, remaining: 2 });
    expect(ledger.map((l) => l.type)).not.toContain("ml"); // maternity isn't balance-counted
  });

  it("adds imported opening usage to what the app records", () => {
    const ledger = leaveLedger({
      entitlement: { cl: 8 },
      opening: { cl: 2.5 },
      requests: [{ type: "cl", days: 1, status: "approved" }],
    });
    expect(ledger.find((l) => l.type === "cl")).toMatchObject({ used: 3.5, remaining: 4.5 });
  });

  it("can go negative when someone is overdrawn rather than clamping at zero", () => {
    const ledger = leaveLedger({ entitlement: { cl: 4 }, opening: { cl: 6.5 }, requests: [] });
    expect(ledger.find((l) => l.type === "cl")?.remaining).toBe(-2.5);
  });

  it("keeps half days exact", () => {
    const ledger = leaveLedger({
      entitlement: { cl: 8 },
      requests: [
        { type: "cl", days: 0.5, status: "approved" },
        { type: "cl", days: 0.5, status: "approved" },
        { type: "cl", days: 1.5, status: "approved" },
      ],
    });
    expect(ledger.find((l) => l.type === "cl")).toMatchObject({ used: 2.5, remaining: 5.5 });
  });
});

describe("Zoho snapshot reconciliation", () => {
  const employee = { name: "Amit Jaison", joinedOn: "2024-01-01" };
  const away = (p: Partial<AwayRow>): AwayRow => ({
    id: Math.random().toString(36),
    email: "a@innovinlabs.com",
    type: "leave",
    leaveType: "cl",
    halfDay: false,
    days: 1,
    startDate: "2026-11-02",
    endDate: "2026-11-02",
    reason: "",
    status: "approved",
    submitterRef: "ref",
    decidedBy: null,
    decidedAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    ...p,
  });
  const snapshot = (available: Record<string, number>, asOf = "2026-09-23T00:00:00.000Z") => ({
    email: "a@innovinlabs.com",
    year: 2026,
    available,
    asOf,
    updatedBy: "Admin",
  });

  // The figures from Zoho's Leave Summary screenshot.
  it("reports the Zoho numbers verbatim when nothing has been requested since", () => {
    const s = summarize(employee, [], 2026, "2026-09-23", snapshot({ cl: 3.5, sl: 5, el: 21, fl: 1 }));
    expect(s.source).toBe("zoho-snapshot");
    const left = Object.fromEntries(s.ledger.map((l) => [l.type, l.remaining]));
    expect(left).toMatchObject({ cl: 3.5, sl: 5, el: 21, fl: 1 });
  });

  it("subtracts all unreconciled local approvals regardless of creation timestamp", () => {
    const s = summarize(
      employee,
      [
        away({ createdAt: "2026-09-30T00:00:00.000Z", days: 1 }), // after → counts
        away({ createdAt: "2026-09-01T00:00:00.000Z", days: 2 }), // before does not prove it is in Zoho
      ],
      2026,
      "2026-09-23",
      snapshot({ cl: 3.5 }),
    );
    expect(s.ledger.find((l) => l.type === "cl")).toMatchObject({ used: 3, remaining: 0.5 });
  });

  it("charges no leave for a day the office closed after the request was filed", () => {
    // Mon 23 – Wed 25 Nov 2026 filed as 3 days; Tuesday is then closed.
    const filed = away({ startDate: "2026-11-23", endDate: "2026-11-25", days: 3, status: "approved", createdAt: "2026-11-01T00:00:00Z" });
    const before = summarize(employee, [filed], 2026, "2026-11-20");
    const after = summarize(employee, [filed], 2026, "2026-11-20", undefined, new Map([["2026-11-24", "Maintenance"]]));
    expect(after.ledger.find((r) => r.type === "cl")!.used).toBe(before.ledger.find((r) => r.type === "cl")!.used - 1);
  });

  it("retains policy history for types omitted from a partial snapshot", () => {
    const old = away({ createdAt: "2026-09-01T00:00:00Z", days: 1 });
    const result = summarize(employee, [old], 2026, "2026-10-26", snapshot({ sl: 5 }));
    expect(result.ledger.find(r => r.type === "cl")).toMatchObject({ used: 1, remaining: 3 });
  });

  it("excludes only explicitly reconciled approved requests for populated types", () => {
    const row = away({ id: "reconciled" });
    const balance = { ...snapshot({ cl: 3 }), reconciledRequestIds: [row.id] };
    expect(summarize(employee, [row], 2026, "2026-10-26", balance).ledger.find(r => r.type === "cl")).toMatchObject({ used: 0, remaining: 3 });
    expect(summarize(employee, [{ ...row, status: "pending" }], 2026, "2026-10-26", balance).ledger.find(r => r.type === "cl")).toMatchObject({ pending: 1 });
  });

  it("keeps Earned Leave carry-forward above the annual grant", () => {
    // Zoho shows 21 available against a 15-day annual entitlement; the display must not clamp.
    const s = summarize(employee, [], 2026, "2026-09-23", snapshot({ el: 21 }));
    const el = s.ledger.find((l) => l.type === "el")!;
    expect(el.remaining).toBe(21);
    expect(el.entitled).toBeGreaterThanOrEqual(21);
  });

  it("falls back to the policy entitlement for types Zoho wasn't recorded for", () => {
    const s = summarize(employee, [], 2026, "2026-09-23", snapshot({ cl: 3.5 }));
    // Only CL was entered; the rest show the signed policy's figures.
    expect(s.ledger.find((l) => l.type === "sl")).toMatchObject({ entitled: 6, remaining: 6 });
    expect(s.ledger.find((l) => l.type === "fl")).toMatchObject({ entitled: 2, remaining: 2 });
  });

  it("labels itself app-only when no admin has copied Zoho figures in", () => {
    const s = summarize(employee, [away({ days: 1 })], 2026, "2026-09-23");
    expect(s.source).toBe("app-only");
    expect(s.asOf).toBeNull();
    // Policy entitlement minus what this app knows about.
    expect(s.ledger.find((l) => l.type === "cl")).toMatchObject({ entitled: 4, used: 1, remaining: 3 });
  });
});

describe("needsApproval", () => {
  it("is true for leave and false for WFH rows left over from before the cut", () => {
    expect(needsApproval({ type: "leave" })).toBe(true);
    expect(needsApproval({ type: "wfh" })).toBe(false);
  });
});

describe("closed office days", () => {
  const closed = new Map([["2026-11-25", "Maintenance"]]);
  it("are not working days, and say why", () => {
    expect(isWorkingDay("2026-11-25")).toBe(true);
    expect(isWorkingDay("2026-11-25", closed)).toBe(false);
    expect(nonWorkingReason("2026-11-25", closed)).toBe("Office closed: Maintenance");
  });
  it("cost no leave and leave the month one working day shorter", () => {
    expect(leaveCost("2026-11-24", "2026-11-26", false, closed)).toBe(2);
    expect(leaveCost("2026-11-25", "2026-11-25", true, closed)).toBe(0);
    expect(workingDaysInMonth(2026, 11, closed)).toBe(workingDaysInMonth(2026, 11) - 1);
  });
});

describe("displayBalances", () => {
  it("prefers live Zoho figures over fallback ledger", () => {
    const out = displayBalances({
      ledger: [{ type: "cl", remaining: 4 }],
      source: "app-only",
      asOf: null,
      zoho: {
        state: "ready",
        data: {
          fetchedAt: "2026-11-20T09:00:00.000Z",
          balances: [{ type: "cl", remaining: 2.5 }, { type: "sl", remaining: null }],
        },
      },
    });
    expect(out.rows).toEqual([{ type: "cl", remaining: 2.5 }, { type: "sl", remaining: null }]);
    expect(out.at).toBe("2026-11-20T09:00:00.000Z");
    expect(out.source).toBe("Zoho People");
    expect(out.shortSource).toBe("Zoho");
    expect(out.fromZoho).toBe(true);
  });

  it("labels stale Zoho reads and falls back to snapshots cleanly", () => {
    const stale = displayBalances({
      ledger: [{ type: "cl", remaining: 4 }],
      source: "zoho-snapshot",
      asOf: "2026-11-01",
      zoho: { state: "stale", data: { fetchedAt: "2026-11-19T09:00:00.000Z", balances: [{ type: "cl", remaining: 3 }] } },
    });
    expect(stale.source).toBe("Zoho People · last available");

    const snap = displayBalances({
      ledger: [{ type: "cl", remaining: 3.5 }],
      source: "zoho-snapshot",
      asOf: "2026-11-01",
      zoho: { state: "unavailable" },
    });
    expect(snap.rows).toEqual([{ type: "cl", remaining: 3.5 }]);
    expect(snap.source).toBe("Copied Zoho balance");
    expect(snap.shortSource).toBe("Zoho");
    expect(snap.at).toBe("2026-11-01");
  });
});
