import { describe, expect, it } from "vitest";
import { flatten, matches, moveIndex, paletteGroups, pushRecent, shortcutLabel, splitMatch, type PaletteItem } from "@/lib/palette";

const I: PaletteItem[] = [
  { id: "p-sana", kind: "people", title: "Sana N.", sub: "Design · leave request waiting" },
  { id: "p-asan", kind: "people", title: "Kiran Asan", sub: "Engineering" },
  { id: "a-sana", kind: "actions", title: "Approve Sana’s leave", sub: "Casual leave · Thu 31 Dec", tag: "Sends" },
  { id: "a-audit", kind: "actions", title: "Open the audit log", sub: "Who changed what" },
  { id: "d-qa", kind: "devices", title: "QA iPhone 13", sub: "With Rahul K.", keywords: "F2LXQ1A9N7" },
  { id: "g-people", kind: "pages", title: "People", sub: "Month grid" },
  ...Array.from({ length: 6 }, (_, n) => ({ id: `c${n}`, kind: "claims" as const, title: `Claim ${n}`, sub: "Cab" })),
];

describe("palette search", () => {
  it("needs every word, in the title, the sub line or the keywords", () => {
    expect(matches(I[0], "sana design")).toBe(true);
    expect(matches(I[0], "sana engineering")).toBe(false);
    expect(matches(I[4], "f2lxq")).toBe(true);
  });

  it("shows Recent and Suggested actions when nothing is typed", () => {
    const g = paletteGroups(I, "  ", "all", ["d-qa", "gone"], ["a-sana", "p-sana", "a-audit"]);
    expect(g.map((x) => x.label)).toEqual(["Recent", "Suggested actions"]);
    expect(g[0].items.map((i) => i.id)).toEqual(["d-qa"]);
    // Only actions are suggested; missing ids drop out.
    expect(g[1].items.map((i) => i.id)).toEqual(["a-sana", "a-audit"]);
  });

  it("shows the whole scope when one is picked and nothing is typed", () => {
    const g = paletteGroups(I, "", "claims", [], []);
    expect(g).toHaveLength(1);
    expect(g[0].label).toBe("Claims");
    expect(g[0].items).toHaveLength(6);
  });

  it("groups hits by kind, four at most, titles starting with the word first", () => {
    const g = paletteGroups(I, "sa", "all", [], []);
    expect(g.map((x) => x.label)).toEqual(["People", "Actions"]);
    expect(g[0].items.map((i) => i.id)).toEqual(["p-sana", "p-asan"]);
    expect(paletteGroups(I, "cab", "all", [], [])[0].items).toHaveLength(4);
    expect(paletteGroups(I, "sana", "actions", [], []).map((x) => x.label)).toEqual(["Actions"]);
  });

  it("walks rows in group order and wraps ↑ ↓", () => {
    const flat = flatten(paletteGroups(I, "sana", "all", [], []));
    expect(flat.map((i) => i.id)).toEqual(["p-sana", "a-sana"]);
    expect(moveIndex(1, 1, 2)).toBe(0);
    expect(moveIndex(0, -1, 2)).toBe(1);
    expect(moveIndex(0, 1, 0)).toBe(0);
  });

  it("highlights the first word where it appears in the title", () => {
    expect(splitMatch("Approve Sana’s leave", "SANA x")).toEqual(["Approve ", "Sana", "’s leave"]);
    expect(splitMatch("People", "zz")).toEqual(["People", "", ""]);
    expect(splitMatch("People", "")).toEqual(["People", "", ""]);
  });

  it("keeps five recents, newest first, without repeats", () => {
    expect(pushRecent(["a", "b", "c", "d", "e"], "c")).toEqual(["c", "a", "b", "d", "e"]);
    expect(pushRecent(["a", "b", "c", "d", "e"], "f")).toEqual(["f", "a", "b", "c", "d"]);
  });

  it("names the shortcut for the platform", () => {
    expect(shortcutLabel("MacIntel")).toBe("⌘K");
    expect(shortcutLabel("iPhone")).toBe("⌘K");
    expect(shortcutLabel("Win32")).toBe("Ctrl K");
    expect(shortcutLabel("Linux x86_64")).toBe("Ctrl K");
  });
});
