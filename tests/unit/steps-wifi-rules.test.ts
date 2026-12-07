import { describe, expect, it } from "vitest";
import { resolveStepDate, sevenDays } from "@/lib/steps-rules";
import { WIFI_MAX_MBPS, capMeasuredMbps, parseSpeedInput, shouldAutoReportWifi, validateWifiReportInput, wifiVerdict } from "@/lib/wifi-rules";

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

describe("parseSpeedInput & validateWifiReportInput", () => {
  it("parses valid speeds and rejects invalid text or out-of-range numbers", () => {
    expect(parseSpeedInput("   ")).toEqual({ ok: true, value: null });
    expect(parseSpeedInput(" 18.54 ")).toEqual({ ok: true, value: 18.5 });
    expect(parseSpeedInput("-5").ok).toBe(false);
    expect(parseSpeedInput("fast").ok).toBe(false);
    expect(parseSpeedInput("10001").ok).toBe(false);
  });

  it("requires seating area and descriptive note on manual reports without speeds", () => {
    expect(validateWifiReportInput({ area: null, note: "", hasMeasuredSpeed: false })).toEqual({
      ok: false,
      errors: {
        area: "Pick where in the office you're sitting.",
        note: "Describe the issue in at least 5 characters.",
      },
    });
    expect(validateWifiReportInput({ area: "Pantry", note: "wifi", hasMeasuredSpeed: false })).toEqual({
      ok: false,
      errors: { note: "Describe the issue in at least 5 characters." },
    });
    expect(validateWifiReportInput({ area: "Pantry", note: "  Drops every call  ", hasMeasuredSpeed: false })).toEqual({
      ok: true,
      area: "Pantry",
      note: "Drops every call",
      manualDownMbps: null,
    });
  });

  it("allows empty note when speed test ran, but validates whitespace or short notes", () => {
    expect(validateWifiReportInput({ area: "Desk area", note: "", hasMeasuredSpeed: true })).toEqual({
      ok: true,
      area: "Desk area",
      note: "",
      manualDownMbps: null,
    });
    expect(validateWifiReportInput({ area: "Desk area", note: "   ", hasMeasuredSpeed: true }).ok).toBe(false);
    expect(validateWifiReportInput({ area: "Desk area", note: "ok", hasMeasuredSpeed: true }).ok).toBe(false);
    expect(validateWifiReportInput({ area: null, note: "Auto-reported: download below 30 Mbps", hasMeasuredSpeed: true, requireArea: false })).toEqual({
      ok: true,
      area: null,
      note: "Auto-reported: download below 30 Mbps",
      manualDownMbps: null,
    });
  });
});

describe("capMeasuredMbps", () => {
  it("caps measured speeds above what the API accepts instead of rejecting them", () => {
    expect(capMeasuredMbps(11_010.1)).toBe(WIFI_MAX_MBPS);
    expect(capMeasuredMbps(250.4)).toBe(250.4);
    expect(capMeasuredMbps(-1)).toBe(0);
  });
});
