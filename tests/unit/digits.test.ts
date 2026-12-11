import { describe, expect, it } from "vitest";
import { digitCells } from "@/lib/digits";

describe("digitCells", () => {
  it("groups in the Indian style and keys from the right", () => {
    const cells = digitCells(10250);
    expect(cells.map((c) => c.char)).toEqual(["1", "0", ",", "2", "5", "0"]);
    expect(cells.at(-1)?.key).toBe("d0");
    expect(cells.find((c) => c.char === ",")).toMatchObject({ digit: null, key: expect.stringMatching(/^s\d+$/) });
  });
  it("keeps the units column when the number gains a digit", () => {
    expect(digitCells(9).at(-1)?.key).toBe("d0");
    expect(digitCells(10).at(-1)?.key).toBe("d0");
  });
  it("uses lakh grouping", () => {
    expect(digitCells(100000).map((c) => c.char).join("")).toBe("1,00,000");
  });
});
