import { describe, expect, it } from "vitest";
import { likelyDuplicate, parseAmount, parseSpentAt, parseUpload, rupees } from "@/lib/claims";
import type { ClaimRow } from "@/lib/types";

const NOW = Date.parse("2026-12-03T10:00:00Z"); // 3:30 pm IST
const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]).toString("base64")}`;
const pdf = `data:application/pdf;base64,${Buffer.from("%PDF-1.7 test").toString("base64")}`;

describe("amounts", () => {
  it("reads rupees into paise, with commas, a ₹ sign and up to two decimals", () => {
    expect(parseAmount("450")).toBe(45000);
    expect(parseAmount("1,250.5")).toBe(125050);
    expect(parseAmount("₹ 99.99")).toBe(9999);
    expect(parseAmount(12)).toBe(1200);
  });
  it("rejects zero, negatives, three decimals, words and anything over ₹1,00,000", () => {
    for (const bad of ["0", "-5", "10.123", "abc", "", "100000.01", null]) expect(parseAmount(bad)).toBeNull();
    expect(parseAmount("100000")).toBe(1_00_000_00);
  });
  it("shows Indian grouping, with paise only when there are any", () => {
    expect(rupees(125050)).toBe("₹1,250.50");
    expect(rupees(1_00_000_00)).toBe("₹1,00,000");
  });
});

describe("date and time spent", () => {
  it("takes IST and stores UTC", () => {
    expect(parseSpentAt("2026-12-03T14:30", NOW)).toEqual({ iso: "2026-12-03T09:00:00.000Z" });
  });
  it("refuses the future, impossible dates, and anything older than 90 days", () => {
    expect(parseSpentAt("2026-12-03T16:00", NOW)).toEqual({ error: "That's in the future" });
    expect(parseSpentAt("2026-02-30T10:00", NOW)).toEqual({ error: "That date doesn't exist" });
    expect(parseSpentAt("2026-08-01T10:00", NOW)).toEqual({ error: "Claims must be within 90 days of spending" });
    expect(parseSpentAt("yesterday", NOW)).toEqual({ error: "Give the date and time you spent it" });
  });
});

describe("uploads", () => {
  it("accepts photos and PDFs whose content matches their type", () => {
    expect(parseUpload({ name: "bill.png", dataUrl: png })).toMatchObject({ mime: "image/png", name: "bill.png" });
    expect(parseUpload({ name: "invoice.pdf", dataUrl: pdf })).toMatchObject({ mime: "application/pdf" });
    expect(parseUpload(undefined)).toBeNull();
  });
  it("refuses other types, mislabelled files, and files over 2 MB", () => {
    expect(parseUpload({ name: "x.gif", dataUrl: "data:image/gif;base64,R0lGOD" })).toEqual({ error: "Only photos (JPEG, PNG, WebP) or PDFs" });
    expect(parseUpload({ name: "x.pdf", dataUrl: png.replace("image/png", "application/pdf") })).toEqual({ error: "That file isn't what its type says" });
    const big = `data:application/pdf;base64,${Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(2_000_001)]).toString("base64")}`;
    expect(parseUpload({ name: "big.pdf", dataUrl: big })).toEqual({ error: "Each file must be under 2 MB" });
    expect(parseUpload({ name: "x", dataUrl: "nope" })).toEqual({ error: "Attach the file as a photo or PDF" });
  });
  it("cleans the file name", () => {
    expect(parseUpload({ name: "../../etc/pass<wd>.png", dataUrl: png })).toMatchObject({ name: "....etcpasswd.png" });
  });
});

describe("likelyDuplicate", () => {
  const base: ClaimRow = { id: "c1", email: "a@innovinlabs.com", category: "Travel", purpose: "Cab", amountPaise: 45000, spentAt: "2026-12-03T04:00:00.000Z", status: "submitted", decidedBy: null, decidedAt: null, reason: "", paidBy: null, paidAt: null, paidRef: "", createdAt: "", updatedAt: "" };
  it("flags the same person, amount and IST day while the first is still live", () => {
    expect(likelyDuplicate([base], "A@innovinlabs.com", 45000, "2026-12-03T12:00:00.000Z")?.id).toBe("c1");
    expect(likelyDuplicate([base], "a@innovinlabs.com", 45001, "2026-12-03T12:00:00.000Z")).toBeNull();
    expect(likelyDuplicate([base], "a@innovinlabs.com", 45000, "2026-12-03T20:00:00.000Z")).toBeNull(); // 4 Dec IST
    expect(likelyDuplicate([{ ...base, status: "rejected" }], "a@innovinlabs.com", 45000, base.spentAt)).toBeNull();
  });
});
