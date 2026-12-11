import { describe, expect, it } from "vitest";
import { cleanEvent, isBlockedRoute, normalizeRoute, shouldPrune } from "@/lib/usage";

describe("usage rules", () => {
  it("normalizeRoute blocks Speak up paths", () => {
    for (const p of ["/grievances", "/grievances/abc", "/speak-up", "/admin/speak-up", "/admin/speak-up?tab=fb", "/api/usage"]) {
      expect(isBlockedRoute(p)).toBe(true);
      expect(normalizeRoute(p)).toBeNull();
    }
  });
  it("blocks doubled-slash Speak up variants and rejects empty segments", () => {
    for (const p of ["//grievances", "//speak-up", "/admin//speak-up"]) {
      expect(isBlockedRoute(p)).toBe(true);
      expect(normalizeRoute(p)).toBeNull();
    }
    expect(normalizeRoute("/feed//x")).toBeNull();
  });
  it("normalizeRoute strips query and ids", () => {
    expect(normalizeRoute("/feed?filter=event#x")).toBe("/feed");
    expect(normalizeRoute("/feed/events/3f2b9c1e-8a7d-4c1b-9e2f-0a1b2c3d4e5f")).toBe("/feed/events/[id]");
    expect(normalizeRoute("/claims/k9x2m4p8q7")).toBe("/claims/[id]");
    expect(normalizeRoute("/Days")).toBe("/days");
    expect(normalizeRoute("/")).toBe("/");
    expect(normalizeRoute("/feed/<script>")).toBeNull();
  });
  it("cleanEvent keeps only allow-listed names and props", () => {
    expect(cleanEvent({ name: "undo", route: "/snacks", props: { feature: "snacks" } })).toEqual({ name: "undo", route: "/snacks", props: { feature: "snacks" } });
    expect(cleanEvent({ name: "undo", route: "/snacks", props: { feature: "snacks", note: "hi" } })).toBeNull();
    expect(cleanEvent({ name: "undo", route: "/snacks", props: {} })).toBeNull();
    expect(cleanEvent({ name: "undo", route: "/snacks", props: { feature: "speakup" } })).toBeNull();
    expect(cleanEvent({ name: "steal", route: "/", props: {} })).toBeNull();
    expect(cleanEvent({ name: "page_view", route: "/grievances", props: {} })).toBeNull();
    expect(cleanEvent({ name: "web_vital", route: "/", props: { metric: "INP", value: 183.6, rating: "good" } })).toEqual({ name: "web_vital", route: "/", props: { metric: "INP", value: 184, rating: "good" } });
    expect(cleanEvent({ name: "web_vital", route: "/", props: { metric: "INP", value: -1, rating: "good" } })).toBeNull();
    expect(cleanEvent({ name: "web_vital", route: "/", props: { metric: "INP", value: Infinity, rating: "good" } })).toBeNull();
  });
  it("prunes at most once a day", () => {
    const day = 86_400_000;
    expect(shouldPrune(day, 0)).toBe(true);
    expect(shouldPrune(day - 1, 0)).toBe(false);
  });
});
