import { describe, expect, it } from "vitest";
import { celebrateOnce } from "@/lib/celebrate";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("celebrateOnce", () => {
  it("is true once per key per day", () => {
    const s = memory();
    expect(celebrateOnce("all-done", "2026-12-11", s)).toBe(true);
    expect(celebrateOnce("all-done", "2026-12-11", s)).toBe(false);
    expect(celebrateOnce("other", "2026-12-11", s)).toBe(true);
    expect(celebrateOnce("all-done", "2026-12-12", s)).toBe(true);
  });
  it("stores under celebrated:<key>", () => {
    const s = memory();
    celebrateOnce("steps", "2026-12-11", s);
    expect(s.getItem("celebrated:steps")).toBe("2026-12-11");
  });
});
