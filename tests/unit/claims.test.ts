import { describe, expect, it } from "vitest";
import { adminTotals, byPerson, claimSteps, dayLabel, daysWaiting, likelyDuplicate, MEMBER_LABEL, memberTotals, parseAmount, parseSpentAt, parseUpload, possibleRepeats, rupees, spentAtFor, spentDayRange } from "@/lib/claims";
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

describe("redesign helpers", () => {
  const row = (o: Partial<ClaimRow>): ClaimRow => ({ id: "x", email: "a@innovinlabs.com", category: "Travel", purpose: "Cab", amountPaise: 10000, spentAt: "2026-12-02T06:30:00.000Z", status: "submitted", decidedBy: null, decidedAt: null, reason: "", paidBy: null, paidAt: null, paidRef: "", createdAt: "2026-12-02T07:00:00.000Z", updatedAt: "2026-12-02T07:00:00.000Z", ...o });

  it("labels statuses in the member's words", () => {
    expect(MEMBER_LABEL.submitted).toBe("Waiting");
    expect(MEMBER_LABEL.rejected).toBe("Not approved");
  });

  it("builds the Sent → Approved → Paid timeline, or Not approved", () => {
    expect(claimSteps(row({})).map((s) => s.state)).toEqual(["done", "todo", "todo"]);
    const paid = claimSteps(row({ status: "paid", decidedAt: "2026-12-03T05:00:00.000Z", paidAt: "2026-12-04T05:00:00.000Z" }));
    expect(paid.map((s) => [s.label, s.state, s.at])).toEqual([["Sent", "done", "2026-12-02T07:00:00.000Z"], ["Approved", "done", "2026-12-03T05:00:00.000Z"], ["Paid", "done", "2026-12-04T05:00:00.000Z"]]);
    expect(claimSteps(row({ status: "rejected", decidedAt: "2026-12-03T05:00:00.000Z" })).map((s) => [s.label, s.state])).toEqual([["Sent", "done"], ["Not approved", "no"]]);
  });

  it("counts days waiting only while a claim is open", () => {
    expect(daysWaiting(row({}), Date.parse("2026-12-07T08:00:00.000Z"))).toBe(5);
    expect(daysWaiting(row({ status: "paid" }), NOW)).toBeNull();
  });

  it("shows the spent day in IST", () => {
    expect(dayLabel("2026-12-02T20:00:00.000Z")).toBe("3 Dec"); // 1:30 am IST on the 3rd
  });

  it("totals what's waiting and what was paid this month (IST payout day)", () => {
    const list = [row({ id: "1" }), row({ id: "2", status: "approved", amountPaise: 5000 }), row({ id: "3", status: "paid", paidAt: "2026-11-30T19:00:00.000Z" }), row({ id: "4", status: "paid", paidAt: "2026-11-30T18:00:00.000Z" })];
    expect(memberTotals(list, "2026-12")).toEqual({ waiting: { paise: 15000, n: 2 }, paid: { paise: 10000, n: 1 } }); // 19:00Z is 00:30 IST on 1 Dec
  });

  it("totals the admin cards and leaves rejected and withdrawn out of the month by person", () => {
    const now = Date.parse("2026-12-09T07:00:00.000Z");
    const list = [row({ id: "1" }), row({ id: "2", status: "approved" }), row({ id: "3", status: "rejected" }), row({ id: "4", email: "b@innovinlabs.com", status: "paid", amountPaise: 30000 }), row({ id: "5", status: "withdrawn" })];
    expect(adminTotals(list, "2026-12", now)).toEqual({ review: { paise: 10000, n: 1, oldest: 7 }, pay: { paise: 10000, n: 1 }, paid: { paise: 30000, n: 1 } });
    const people = byPerson(list, "2026-12");
    expect(people.map((p) => [p.email, p.n, p.total, p.paid, p.toPay])).toEqual([["b@innovinlabs.com", 1, 30000, 30000, 0], ["a@innovinlabs.com", 2, 20000, 0, 10000]]);
  });

  it("pairs possible repeats in one pass, ignoring settled-out claims", () => {
    const list = [row({ id: "1" }), row({ id: "2", email: "A@innovinlabs.com", spentAt: "2026-12-02T15:00:00.000Z" }), row({ id: "3", status: "rejected" }), row({ id: "4", amountPaise: 1 })];
    const reps = possibleRepeats(list);
    expect(reps.get("1")?.id).toBe("2");
    expect(reps.get("2")?.id).toBe("1");
    expect(reps.has("3") || reps.has("4")).toBe(false);
  });

  it("sends a time the server accepts for every day the picker offers", () => {
    expect(spentAtFor("2026-12-03", NOW)).toBe("2026-12-03T15:29"); // today: now less a minute
    expect(spentAtFor("2026-12-01", NOW)).toBe("2026-12-01T12:00");
    const { min, max } = spentDayRange(NOW);
    expect(max).toBe("2026-12-03");
    expect(parseSpentAt(spentAtFor(min, NOW), NOW)).toHaveProperty("iso");
    const before = new Date(Date.parse(`${min}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    expect(parseSpentAt(spentAtFor(before, NOW), NOW)).toHaveProperty("error");
    expect(parseSpentAt(spentAtFor(max, NOW), NOW)).toHaveProperty("iso");
  });
});
