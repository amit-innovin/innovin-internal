import { describe, expect, it } from "vitest";
import { fixProblem } from "@/lib/fixes";

const today = "2026-12-10";

describe("fixProblem", () => {
  it("sends today to marking, except asking to be marked in the office", () => {
    expect(fixProblem({ date: "2026-12-10", today, to: "remote", recorded: null })).toBe("Mark today instead");
    expect(fixProblem({ date: "2026-12-10", today, to: "office", recorded: null })).toBeNull();
    expect(fixProblem({ date: "2026-12-10", today, to: "office", recorded: "remote" })).toBeNull();
    expect(fixProblem({ date: "2026-12-10", today, to: "office", recorded: "office" })).toBe("That's already what's recorded");
  });
  it("refuses a day that hasn't happened", () => {
    expect(fixProblem({ date: "2026-12-11", today, to: "office", recorded: null })).toBe("You can't fix a day that hasn't happened yet");
  });
  it("refuses a day more than 31 days back", () => {
    expect(fixProblem({ date: "2026-11-08", today, to: "office", recorded: null })).toBe("That day is too long ago to fix here. Ask an admin.");
  });
  it("accepts 31 days back", () => {
    expect(fixProblem({ date: "2026-11-09", today, to: "office", recorded: null })).toBeNull();
  });
  it("refuses a no-op", () => {
    expect(fixProblem({ date: "2026-12-08", today, to: "remote", recorded: "remote" })).toBe("That's already what's recorded");
  });
  it("accepts a normal fix", () => {
    expect(fixProblem({ date: "2026-12-08", today, to: "office", recorded: null })).toBeNull();
  });
});
