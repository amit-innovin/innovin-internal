import { describe, expect, it } from "vitest";
import { auditSince, auditTime, byLabel, dayHeading, filterAudit, groupByDay, istDay, kindLabel, type AuditView } from "@/lib/audit-view";

const row = (id: string, at: string, o: Partial<AuditView> = {}): AuditView => ({
  id, at, by: "amit@x.com", byName: "Amit J.", kind: "leave", about: "sana@x.com", aboutName: "Sana N.",
  what: "approved Sana N.’s casual leave for 31 Dec", from: "Pending", to: "Approved", note: "Family function", link: "", ...o,
});

describe("audit log view", () => {
  it("reads days and times in IST", () => {
    expect(istDay("2026-12-09T19:00:00.000Z")).toBe("2026-12-10");
    expect(auditTime("2026-12-10T05:32:00.000Z")).toBe("11:02 am");
  });

  it("starts each When chip at IST midnight", () => {
    expect(auditSince("today", "2026-12-10")).toBe("2026-12-09T18:30:00.000Z");
    expect(auditSince("7", "2026-12-10")).toBe("2026-12-03T18:30:00.000Z");
    expect(auditSince("30", "2026-12-10")).toBe("2026-11-10T18:30:00.000Z");
    expect(auditSince("all", "2026-12-10")).toBe("1970-01-01T00:00:00.000Z");
  });

  it("filters by who it was about, who did it, kind and words", () => {
    const rows = [row("1", "2026-12-10T05:00:00Z"), row("2", "2026-12-10T04:00:00Z", { by: "priya@x.com", byName: "Priya R.", kind: "claim", about: "rahul@x.com", aboutName: "Rahul K.", what: "approved Rahul K.’s claim", note: "" })];
    expect(filterAudit(rows, { about: "sana@x.com" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterAudit(rows, { by: "priya@x.com" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterAudit(rows, { kind: "claim" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterAudit(rows, { kind: "all" })).toHaveLength(2);
    expect(filterAudit(rows, { q: " FAMILY " }).map((r) => r.id)).toEqual(["1"]);
    expect(filterAudit(rows, { q: "priya" }).map((r) => r.id)).toEqual(["2"]);
  });

  it("groups rows by IST day with Today and Yesterday headings", () => {
    const g = groupByDay([row("1", "2026-12-10T05:00:00Z"), row("2", "2026-12-09T20:00:00Z"), row("3", "2026-12-09T05:00:00Z"), row("4", "2026-12-08T05:00:00Z")], "2026-12-10");
    expect(g.map((x) => [x.label, x.rows.map((r) => r.id)])).toEqual([
      ["Today · Thu 10 Dec", ["1", "2"]], ["Yesterday · Wed 9 Dec", ["3"]], ["Tue 8 Dec", ["4"]],
    ]);
    expect(dayHeading("2026-11-20", "2026-12-10")).toBe("Fri 20 Nov");
  });

  it("says You for your own changes and names kinds", () => {
    expect(byLabel(row("1", "2026-12-10T05:00:00Z"), "Amit@X.com")).toBe("You");
    expect(byLabel(row("1", "2026-12-10T05:00:00Z"), "priya@x.com")).toBe("Amit J.");
    expect(kindLabel("speakup")).toBe("Speak up status");
  });
});
