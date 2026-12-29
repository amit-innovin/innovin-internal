import { describe, expect, it } from "vitest";
import type { DirectoryPerson } from "@/lib/around";
import {
  birthdayLabel, earliestSlot, emptyText, facts, filterPeople, groupPeople, hiState, rowLine, sendLabel, sendingText, suggestedSlot, timeWords, yearsLabel,
} from "@/lib/people";

const p = (name: string, extra: Partial<DirectoryPerson> = {}): DirectoryPerson => ({
  email: `${name.toLowerCase().replace(/\s/g, "")}@x`, name, pic: null, team: null, today: null, officeDays: [], me: false,
  birthday: null, birthdayHidden: false, years: null, ...extra,
});
const people = [
  p("Zed Q", { team: "Design", today: "office" }),
  p("Amit J", { team: "Engineering", today: "office", me: true }),
  p("Priya R", { team: "Design", today: "remote", officeDays: [0, 2, 4] }),
  p("Noteam N", { today: "leave" }),
];

describe("filterPeople", () => {
  it("searches name or team; a status filter leaves you out", () => {
    expect(filterPeople(people, "all", "").length).toBe(4);
    expect(filterPeople(people, "office", "").map((x) => x.name)).toEqual(["Zed Q"]);
    expect(filterPeople(people, "all", "design").map((x) => x.name)).toEqual(["Zed Q", "Priya R"]);
    expect(filterPeople(people, "all", "  PRI ").map((x) => x.name)).toEqual(["Priya R"]);
  });
});

describe("groupPeople", () => {
  it("by team: teams A–Z, people A–Z, no team last", () => {
    expect(groupPeople(people, true).map((g) => [g.title, g.people.map((x) => x.name)])).toEqual([
      ["Design", ["Priya R", "Zed Q"]], ["Engineering", ["Amit J"]], ["Other", ["Noteam N"]],
    ]);
  });
  it("A–Z: one group, and none when empty", () => {
    expect(groupPeople(people, false).map((g) => g.title)).toEqual(["A–Z"]);
    expect(groupPeople([], false)).toEqual([]);
  });
});

describe("wording", () => {
  it("row line adds the team only in A–Z", () => {
    expect(rowLine(people[2], true)).toBe("Usually Mon, Wed, Fri");
    expect(rowLine(people[2], false)).toBe("Design · Usually Mon, Wed, Fri");
    expect(rowLine(people[0], true)).toBe("Usual days not set");
  });
  it("empty states follow the board", () => {
    expect(emptyText("office", "")).toBe("Nobody else is in the office yet.");
    expect(emptyText("all", "xyz")).toBe('Nobody matches "xyz".');
  });
  it("facts: usual days, birthday (Hidden when hidden), whole years", () => {
    expect(facts(p("A", { officeDays: [1, 3], birthday: "03-14", years: 3 })).map((f) => f.v)).toEqual(["Tue, Thu", "14 Mar", "3 years"]);
    expect(birthdayLabel({ birthday: null, birthdayHidden: true })).toBe("Hidden");
    expect(birthdayLabel({ birthday: null, birthdayHidden: false })).toBe("Not set");
    expect([yearsLabel(0), yearsLabel(1), yearsLabel(null)]).toEqual(["New this year", "1 year", "Not set"]);
  });
  it("send button and the held toast", () => {
    expect([sendLabel(null, null), sendLabel("chai", null), sendLabel("chai", "now"), sendLabel("five", null), sendLabel("thanks", null)])
      .toEqual(["Pick one", "Pick a time", "Send chai break invite", "Send high five", "Send thanks"]);
    expect(sendingText("lunch", "Priya", "30")).toBe("Inviting Priya to lunch in 30 min…");
    expect(sendingText("chai", "Priya", "16:30")).toBe("Inviting Priya to chai break at 4:30 pm…");
    expect(sendingText("five", "Priya")).toBe("Sending high five to Priya…");
    expect(timeWords("now")).toBe("now");
  });
});

describe("hiState", () => {
  const me = { sayHi: true, inOffice: true, left: 3 };
  const them = { today: "office" as const, sayHi: true };
  it("checks in the board's order: you off, not both in the office, they're off, the limit", () => {
    expect(hiState(them, me)).toBe("ok");
    expect(hiState(them, { ...me, sayHi: false })).toBe("me-off");
    expect(hiState(them, { ...me, inOffice: false })).toBe("not-office");
    expect(hiState({ ...them, today: "remote" }, me)).toBe("not-office");
    expect(hiState({ ...them, sayHi: false }, me)).toBe("they-off");
    expect(hiState({ today: "office", sayHi: undefined }, me)).toBe("they-off");
    expect(hiState(them, { ...me, left: 0 })).toBe("limit");
  });
});

describe("invite times", () => {
  it("quarter hours from 9:00, the suggestion about an hour ahead", () => {
    expect(earliestSlot(8 * 60)).toBe(540);
    expect(earliestSlot(10 * 60 + 1)).toBe(615);
    expect(earliestSlot(10 * 60)).toBe(615);
    expect(suggestedSlot(15 * 60 + 20)).toBe(16 * 60 + 30);
  });
});
