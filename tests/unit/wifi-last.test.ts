import { describe, expect, it } from "vitest";
import { parseLastCheck } from "@/lib/wifi-last";

describe("parseLastCheck", () => {
  it("reads a saved check", () => {
    expect(parseLastCheck(JSON.stringify({ down: 84.2, up: 40, delayMs: 12, at: "2026-12-03T09:30:00.000Z" })))
      .toEqual({ down: 84.2, up: 40, delayMs: 12, at: "2026-12-03T09:30:00.000Z" });
  });
  it("keeps a check whose upload or delay couldn't be measured", () => {
    expect(parseLastCheck(JSON.stringify({ down: 5, up: null, at: "2026-12-03T09:30:00.000Z" }))).toEqual({ down: 5, up: null, delayMs: null, at: "2026-12-03T09:30:00.000Z" });
  });
  it("ignores nothing, junk, or a check without a speed or time", () => {
    expect(parseLastCheck(null)).toBeNull();
    expect(parseLastCheck("not json")).toBeNull();
    expect(parseLastCheck(JSON.stringify({ down: -1, at: "2026-12-03T09:30:00.000Z" }))).toBeNull();
    expect(parseLastCheck(JSON.stringify({ down: 50, at: "yesterday-ish" }))).toBeNull();
    expect(parseLastCheck(JSON.stringify({ at: "2026-12-03T09:30:00.000Z" }))).toBeNull();
  });
});
