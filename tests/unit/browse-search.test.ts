import { describe, expect, it } from "vitest";
import { search } from "@/lib/browse-search";

describe("browse search", () => {
  it("shows everything for an empty query", () => {
    expect(search("  ").length).toBeGreaterThan(10);
  });
  it("finds pages by the words people use", () => {
    expect(search("bill")[0]).toBe("/claims");
    expect(search("leave")[0]).toBe("/days");
    expect(search("logout")).toEqual(["/account"]);
    expect(search("macbook")).toEqual(["/devices"]);
  });
  it("matches word starts and ignores punctuation and case", () => {
    expect(search("WI")).toContain("/wifi");
    expect(search("wi-fi")).toContain("/wifi");
    expect(search("sign out")).toEqual(["/account"]);
  });
  it("needs every word to match", () => {
    expect(search("leave laptop")).toEqual([]);
    expect(search("zzz")).toEqual([]);
  });
});
