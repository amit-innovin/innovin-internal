import { describe, expect, it } from "vitest";
import { createUsageQueue } from "@/lib/usage-queue";
import type { UsageEventInput } from "@/lib/usage";

const ev = (n = 0): UsageEventInput => ({ name: "page_view", route: `/r${n}`, props: {} });

function setup(maxBatch?: number) {
  const posts: { batch: UsageEventInput[]; beacon: boolean }[] = [];
  let pending: (() => void) | null = null;
  const q = createUsageQueue({
    post: (batch, beacon) => posts.push({ batch, beacon }),
    maxBatch,
    setTimer: (fn) => { pending = fn; return 1; },
    clearTimer: () => { pending = null; },
  });
  return { q, posts, fire: () => { const f = pending; pending = null; f?.(); } };
}

describe("usage queue", () => {
  it("posts after flushMs with everything queued", () => {
    const { q, posts, fire } = setup();
    q.add(ev(1)); q.add(ev(2));
    expect(posts).toHaveLength(0);
    fire();
    expect(posts).toEqual([{ batch: [ev(1), ev(2)], beacon: false }]);
    expect(q.size()).toBe(0);
  });
  it("posts at once at maxBatch and starts a new batch", () => {
    const { q, posts, fire } = setup(3);
    for (let i = 0; i < 4; i++) q.add(ev(i));
    expect(posts).toHaveLength(1);
    expect(posts[0].batch).toHaveLength(3);
    fire();
    expect(posts).toHaveLength(2);
    expect(posts[1].batch).toEqual([ev(3)]);
  });
  it("flush twice posts once", () => {
    const { q, posts } = setup();
    q.add(ev());
    q.flush(false); q.flush(false);
    expect(posts).toHaveLength(1);
  });
  it("flush(true) passes viaBeacon", () => {
    const { q, posts } = setup();
    q.add(ev());
    q.flush(true);
    expect(posts[0].beacon).toBe(true);
  });
});
