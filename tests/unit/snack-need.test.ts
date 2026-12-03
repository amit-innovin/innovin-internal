import { describe, expect, it } from "vitest";
import { snackNeed } from "@/lib/snack-need";

const t = (s: string) => s;
describe("snackNeed", () => {
  it("names the cut-off while picks are open", () => {
    expect(snackNeed({ open: true, ordered: false, orderAt: "12:00" }, 3, t)).toEqual({ title: "Snack order goes in at 12:00", urgent: false });
  });
  it("after the cut-off asks to place the order, with the pick count", () => {
    expect(snackNeed({ open: false, ordered: false, orderAt: "12:00", picks: [{ count: 2 }, { count: 3 }] }, 3, t)).toEqual({ title: "Place today's snack order · 5 picks", urgent: true });
    expect(snackNeed({ open: false, ordered: false, orderAt: "12:00", picks: [{ count: 1 }] }, 3, t)?.title).toBe("Place today's snack order · 1 pick");
    expect(snackNeed({ open: false, ordered: false, orderAt: "12:00" }, 3, t)?.title).toBe("Place today's snack order · 0 picks");
  });
  it("says nothing once ordered, or with an empty shelf", () => {
    expect(snackNeed({ open: false, ordered: true, orderAt: "12:00" }, 3, t)).toBeNull();
    expect(snackNeed({ open: true, ordered: false, orderAt: "12:00" }, 0, t)).toBeNull();
  });
});
