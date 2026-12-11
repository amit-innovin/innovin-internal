import { beforeEach, describe, expect, it, vi } from "vitest";

describe("usageActor", () => {
  beforeEach(() => { vi.resetModules(); delete process.env.USAGE_SECRET; process.env.SESSION_SECRET = "s1"; });
  it("is stable per person, case-insensitive, and never contains the email", async () => {
    const { usageActor } = await import("@/lib/usage-actor");
    const a = usageActor("Priya@innovinlabs.com");
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(usageActor("priya@innovinlabs.com ")).toBe(a);
    expect(usageActor("ravi@innovinlabs.com")).not.toBe(a);
    expect(a).not.toContain("priya");
  });
  it("changes with the secret", async () => {
    const first = (await import("@/lib/usage-actor")).usageActor("p@innovinlabs.com");
    vi.resetModules(); process.env.USAGE_SECRET = "other";
    expect((await import("@/lib/usage-actor")).usageActor("p@innovinlabs.com")).not.toBe(first);
  });
});
