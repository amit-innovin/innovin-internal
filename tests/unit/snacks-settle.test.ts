import { describe, expect, it } from "vitest";
import { popularToday, settleOrder } from "@/lib/snacks-rules";

const items = [
  { id: "samosa", status: "shelf" },
  { id: "soda", status: "shelf" },
  { id: "coffee", status: "shelf", minQty: 5 },
  { id: "pizza", status: "shelf", minQty: 2 },
  { id: "gone", status: "dismissed" },
];
const pick = (voterRef: string, itemId: string, backupId: string | null = null) => ({ voterRef, itemId, backupId });

describe("settleOrder", () => {
  it("gives plain picks as they are", () => {
    const s = settleOrder(items, [pick("a", "samosa"), pick("b", "samosa"), pick("c", "soda")]);
    expect(s.final).toEqual({ a: "samosa", b: "samosa", c: "soda" });
    expect(s.counts).toMatchObject({ samosa: 2, soda: 1, coffee: 0 });
    expect(s.short).toEqual({ coffee: 0, pizza: 0 });
  });

  it("moves a short deal's joiners to their backups and keeps a deal that made it", () => {
    const s = settleOrder(items, [pick("a", "coffee", "soda"), pick("b", "coffee", "samosa"), pick("c", "coffee", "soda"), pick("d", "pizza", "soda"), pick("e", "pizza", "soda")]);
    expect(s.final).toEqual({ a: "soda", b: "samosa", c: "soda", d: "pizza", e: "pizza" });
    expect(s.counts).toEqual({ samosa: 1, soda: 2, coffee: 0, pizza: 2 });
    expect(s.short).toEqual({ coffee: 3 });
  });

  it("gives nothing when the backup is missing, off the shelf or itself a deal", () => {
    const s = settleOrder(items, [pick("a", "coffee"), pick("b", "coffee", "gone"), pick("c", "coffee", "pizza"), pick("d", "gone")]);
    expect(s.final).toEqual({ a: null, b: null, c: null, d: null });
    expect(Object.values(s.counts).every((n) => n === 0)).toBe(true);
  });
});

describe("popularToday", () => {
  it("lists items with two or more picks, most first, up to the limit", () => {
    expect(popularToday({ a: 1, b: 4, c: 2, d: 3, e: 2 })).toEqual(["b", "d", "c"]);
    expect(popularToday({ a: 1, b: 0 })).toEqual([]);
  });
});
