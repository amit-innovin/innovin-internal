import { describe, expect, it } from "vitest";
import { sheetDragEnd } from "@/lib/sheet-drag";

describe("sheetDragEnd", () => {
  it("settles a short, slow drag", () => expect(sheetDragEnd(100, 0.1, 400)).toBe("settle"));
  it("closes past 30% of the height", () => expect(sheetDragEnd(130, 0.1, 400)).toBe("close"));
  it("closes on a quick flick", () => expect(sheetDragEnd(30, 0.8, 400)).toBe("close"));
  it("settles a flick that barely moved", () => expect(sheetDragEnd(20, 0.8, 400)).toBe("settle"));
});
