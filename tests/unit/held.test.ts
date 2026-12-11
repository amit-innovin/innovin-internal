import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHeldSends, type HeldRequest } from "@/lib/held";

const wave = (who = "priya"): HeldRequest => ({ url: "/api/lab", method: "POST", json: { wave: who } });

function setup(ok = true) {
  const commits: { req: HeldRequest; keepalive: boolean }[] = [];
  const held = createHeldSends({
    commit: async (req, keepalive) => { commits.push({ req, keepalive }); return ok; },
  });
  return { held, commits };
}

describe("held sends", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("commits after delayMs, not before", async () => {
    const { held, commits } = setup();
    held.hold("w", wave());
    await vi.advanceTimersByTimeAsync(4999);
    expect(commits).toHaveLength(0);
    expect(held.pending()).toEqual(["w"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(commits).toEqual([{ req: wave(), keepalive: false }]);
    expect(held.pending()).toEqual([]);
  });

  it("undo before the delay sends nothing and returns true; after, returns false", async () => {
    const { held, commits } = setup();
    held.hold("w", wave());
    await vi.advanceTimersByTimeAsync(2000);
    expect(held.undo("w")).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(commits).toHaveLength(0);

    held.hold("w", wave());
    await vi.advanceTimersByTimeAsync(5000);
    expect(held.undo("w")).toBe(false);
    expect(commits).toHaveLength(1);
  });

  it("holding the same key again replaces the pending request", async () => {
    const { held, commits } = setup();
    held.hold("w", wave("priya"));
    await vi.advanceTimersByTimeAsync(3000);
    held.hold("w", wave("arjun"));
    expect(held.pending()).toEqual(["w"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(commits).toEqual([{ req: wave("arjun"), keepalive: false }]);
  });

  it("flushAll commits each pending send once with keepalive", async () => {
    const { held, commits } = setup();
    held.hold("a", wave("priya"));
    held.hold("b", wave("arjun"));
    held.flushAll();
    expect(commits).toEqual([
      { req: wave("priya"), keepalive: true },
      { req: wave("arjun"), keepalive: true },
    ]);
    expect(held.pending()).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(commits).toHaveLength(2);
  });

  it("a second flushAll is a no-op", () => {
    const { held, commits } = setup();
    held.hold("a", wave());
    held.flushAll();
    held.flushAll();
    expect(commits).toHaveLength(1);
  });

  it("onSent gets false when commit fails", async () => {
    const { held } = setup(false);
    const onSent = vi.fn();
    held.hold("w", wave(), onSent);
    await vi.advanceTimersByTimeAsync(5000);
    expect(onSent).toHaveBeenCalledWith(false);

    const thrown = createHeldSends({ commit: () => Promise.reject(new Error("offline")) });
    const onThrown = vi.fn();
    thrown.hold("w", wave(), onThrown);
    await vi.advanceTimersByTimeAsync(5000);
    expect(onThrown).toHaveBeenCalledWith(false);
  });
});
