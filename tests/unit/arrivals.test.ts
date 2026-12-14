import { describe, expect, it } from "vitest";
import { newArrivals, arrivalOrder } from "@/lib/arrivals";

describe("newArrivals", () => {
  it("returns ids in next that weren't in prev, in next's order", () => {
    expect(newArrivals(["a", "b"], ["a", "c", "b", "d"])).toEqual(["c", "d"]);
  });
  it("is empty when nobody new appeared, or people only left", () => {
    expect(newArrivals(["a", "b"], ["a", "b"])).toEqual([]);
    expect(newArrivals(["a", "b"], ["b"])).toEqual([]);
  });
  it("treats everyone as new against an empty list (callers skip the first poll)", () => {
    expect(newArrivals([], ["a"])).toEqual(["a"]);
  });
});

describe("arrivalOrder", () => {
  it("puts the newest arrival first, then the rest as the API returns them", () => {
    expect(arrivalOrder(["a", "b", "c", "d"], ["d", "b"])).toEqual(["d", "b", "a", "c"]);
  });
  it("ignores arrivals who have since left", () => {
    expect(arrivalOrder(["a", "b"], ["z", "b"])).toEqual(["b", "a"]);
  });
});
