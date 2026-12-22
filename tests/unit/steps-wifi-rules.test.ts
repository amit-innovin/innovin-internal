import { describe, expect, it } from "vitest";
import { resolveStepDate, sevenDays } from "@/lib/steps-rules";
import { WIFI_AUTO_NOTE, WIFI_MAX_MBPS, canMoveWifi, capMeasuredMbps, shouldAutoReportWifi, validateWifiReportInput, wifiVerdict } from "@/lib/wifi-rules";

describe("sevenDays", () => {
  it("is the last 7 days ending today, oldest first, with missing days at 0", () =>
    expect(sevenDays([{ date: "2026-11-18", steps: 4000 }, { date: "2026-11-14", steps: 12000 }, { date: "2026-11-01", steps: 9 }], "2026-11-18")).toEqual([
      { date: "2026-11-12", steps: 0 }, { date: "2026-11-13", steps: 0 }, { date: "2026-11-14", steps: 12000 }, { date: "2026-11-15", steps: 0 },
      { date: "2026-11-16", steps: 0 }, { date: "2026-11-17", steps: 0 }, { date: "2026-11-18", steps: 4000 },
    ]));
});

describe("resolveStepDate", () => {
  it("defaults empty to today and accepts any day in the last 7 days", () => {
    expect(resolveStepDate(undefined, "2026-11-18")).toBe("2026-11-18");
    expect(resolveStepDate("", "2026-11-18")).toBe("2026-11-18");
    expect(resolveStepDate("2026-11-18", "2026-11-18")).toBe("2026-11-18");
    expect(resolveStepDate("2026-11-12", "2026-11-18")).toBe("2026-11-12");
  });

  it("rejects future dates, dates older than 6 days back, and invalid dates", () => {
    expect(resolveStepDate("2026-11-19", "2026-11-18")).toBeNull();
    expect(resolveStepDate("2026-11-11", "2026-11-18")).toBeNull();
    expect(resolveStepDate("2026-02-30", "2026-03-01")).toBeNull();
    expect(resolveStepDate("not-a-date", "2026-11-18")).toBeNull();
  });
});

describe("wifiVerdict & auto-report threshold", () => {
  const ok = { down: 50, up: 1, delayMs: 250 };
  it("is good at or above 30 Mbps download and low delay", () => {
    expect(wifiVerdict(ok)).toBe("good");
    expect(wifiVerdict({ ...ok, down: 30 })).toBe("good");
  });
  it("is slow below 30 Mbps download or at extreme delay", () => {
    expect(wifiVerdict({ ...ok, down: 29.9 })).toBe("slow");
    expect(wifiVerdict({ ...ok, down: 9.9 })).toBe("slow");
    expect(wifiVerdict({ ...ok, delayMs: 601 })).toBe("slow");
  });
  it("flags only sub-30 Mbps finite speeds for automatic reporting", () => {
    expect(shouldAutoReportWifi(0)).toBe(true);
    expect(shouldAutoReportWifi(29.9)).toBe(true);
    expect(shouldAutoReportWifi(30)).toBe(false);
    expect(shouldAutoReportWifi(85)).toBe(false);
    expect(shouldAutoReportWifi(null)).toBe(false);
    expect(shouldAutoReportWifi(-1)).toBe(false);
  });
});

describe("validateWifiReportInput", () => {
  it("a report from the form needs where you are and what's happening; the note is optional", () => {
    expect(validateWifiReportInput({ area: null, issue: null, note: "", requireIssue: true })).toEqual({
      ok: false,
      errors: { area: "Pick where in the office you are.", issue: "Pick what's happening." },
    });
    expect(validateWifiReportInput({ area: "Pantry", issue: "Keeps dropping", note: "", requireIssue: true })).toEqual({
      ok: true, area: "Pantry", issue: "Keeps dropping", note: "",
    });
    expect(validateWifiReportInput({ area: "Pantry", issue: "Keeps dropping", note: "  Drops every call  ", requireIssue: true })).toEqual({
      ok: true, area: "Pantry", issue: "Keeps dropping", note: "Drops every call",
    });
  });

  it("rejects unknown areas and problems, whitespace-only or very short notes, and long ones", () => {
    expect(validateWifiReportInput({ area: "Roof", issue: "Slow speed" }).ok).toBe(false);
    expect(validateWifiReportInput({ area: "Pantry", issue: "Haunted" }).ok).toBe(false);
    expect(validateWifiReportInput({ area: "Desk area", note: "   " }).ok).toBe(false);
    expect(validateWifiReportInput({ area: "Desk area", note: "ok" }).ok).toBe(false);
    expect(validateWifiReportInput({ area: "Desk area", note: "x".repeat(301) }).ok).toBe(false);
  });

  it("an automatic slow report can arrive before you say where you're sitting", () => {
    expect(validateWifiReportInput({ area: null, note: WIFI_AUTO_NOTE, requireArea: false })).toEqual({
      ok: true, area: null, issue: null, note: "Auto-reported: download below 30 Mbps",
    });
  });
});

describe("canMoveWifi", () => {
  it("acknowledges only new reports, fixes new or acknowledged ones, and never moves older reports", () => {
    expect(canMoveWifi("new", "ack")).toBe(true);
    expect(canMoveWifi("ack", "ack")).toBe(false);
    expect(canMoveWifi("fixed", "ack")).toBe(false);
    expect(canMoveWifi("new", "fixed")).toBe(true);
    expect(canMoveWifi("ack", "fixed")).toBe(true);
    expect(canMoveWifi("fixed", "fixed")).toBe(false);
    expect(canMoveWifi(null, "ack")).toBe(false);
    expect(canMoveWifi(undefined, "fixed")).toBe(false);
  });
});

describe("capMeasuredMbps", () => {
  it("caps measured speeds above what the API accepts instead of rejecting them", () => {
    expect(capMeasuredMbps(11_010.1)).toBe(WIFI_MAX_MBPS);
    expect(capMeasuredMbps(250.4)).toBe(250.4);
    expect(capMeasuredMbps(-1)).toBe(0);
  });
});
