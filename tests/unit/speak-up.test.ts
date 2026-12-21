import { describe, expect, it } from "vitest";
import { draftFresh, parseDraft, speakUpTip } from "@/lib/speak-up";

const DAY = 24 * 60 * 60_000;

describe("speakUpTip: on-device nudges when a message could identify you", () => {
  it("flags an exact time", () => {
    for (const t of ["It happened at 3pm", "around 10:30 am in the pantry", "at 9 PM", "by 11:05pm"]) expect(speakUpTip(t)).toMatch(/exact time/);
  });
  it("flags details only you would know", () => {
    for (const t of ["Someone moved my desk again", "My team lead shouts", "I'm the only one on nights", "As the only designer here"]) expect(speakUpTip(t)).toMatch(/only you would know/);
  });
  it("says nothing for an ordinary message", () => {
    for (const t of ["", "The pantry tap leaks", "One afternoon the AC stopped", "We met at 3 and talked", "Sprint 12 planning"]) expect(speakUpTip(t)).toBeNull();
  });
  it("stays fast on long, crafted input", () => {
    const start = performance.now();
    speakUpTip("1".repeat(1999) + " am");
    speakUpTip("my ".repeat(700));
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe("draftFresh: drafts expire after 7 days", () => {
  const now = Date.parse("2026-12-21T10:00:00Z");
  it("keeps a draft from within the week", () => {
    expect(draftFresh(now - 6 * DAY, now)).toBe(true);
    expect(draftFresh(now, now)).toBe(true);
  });
  it("drops one 7 days or older, or from the future", () => {
    expect(draftFresh(now - 7 * DAY, now)).toBe(false);
    expect(draftFresh(now + DAY, now)).toBe(false);
    expect(draftFresh(Number.NaN, now)).toBe(false);
  });
});

describe("parseDraft: only a draft with the exact shape we write is trusted", () => {
  const now = Date.parse("2026-12-21T10:00:00Z");
  const ok = (v: unknown) => JSON.stringify(v);
  it("reads a valid draft", () => {
    expect(parseDraft(ok({ topic: "Facilities", text: "Tap leaks", at: now - DAY }), now)).toEqual({ topic: "Facilities", text: "Tap leaks", at: now - DAY });
    expect(parseDraft(ok({ topic: null, text: "x", at: now }), now)?.topic).toBeNull();
  });
  it("rejects malformed, tampered, oversized or stale values", () => {
    for (const raw of [
      null, "", "{", "[]", "null", "42",
      ok({ topic: "Facilities", text: 5, at: now }),
      ok({ topic: "<script>", text: "x", at: now }),
      ok({ topic: null, text: "   ", at: now }),
      ok({ topic: null, text: "x".repeat(2001), at: now }),
      ok({ topic: null, text: "x", at: "today" }),
      ok({ topic: null, text: "x", at: now - 8 * DAY }),
      "x".repeat(9000),
    ]) expect(parseDraft(raw, now)).toBeNull();
  });
});
