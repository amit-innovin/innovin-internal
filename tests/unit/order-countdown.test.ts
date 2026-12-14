import { describe, expect, it } from "vitest";
import { orderCountdown } from "@/lib/order-countdown";

const cutoff = "2026-12-12T15:30:00+05:30";
const at = (iso: string) => Date.parse(iso);

describe("orderCountdown", () => {
  it("reads hours, minutes and seconds", () => {
    expect(orderCountdown(at("2026-12-12T11:01:55+05:30"), cutoff)).toBe("4h 28m 05s");
  });
  it("drops the hours under an hour", () => {
    expect(orderCountdown(at("2026-12-12T15:01:55+05:30"), cutoff)).toBe("28m 05s");
    expect(orderCountdown(at("2026-12-12T15:29:30+05:30"), cutoff)).toBe("00m 30s");
  });
  it("is null at and after the cutoff", () => {
    expect(orderCountdown(at(cutoff), cutoff)).toBeNull();
    expect(orderCountdown(at("2026-12-12T16:00:00+05:30"), cutoff)).toBeNull();
  });
  it("is null for an unreadable cutoff", () => {
    expect(orderCountdown(0, "nope")).toBeNull();
  });
});
