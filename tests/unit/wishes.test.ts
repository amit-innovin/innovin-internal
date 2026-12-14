import { describe, expect, it } from "vitest";
import { alreadyWished, groupWishes, isOccasion, isWished } from "@/lib/wishes";
import type { NoticeRow } from "@/lib/types";

const ME = "me@innovinlabs.com";
let n = 0;
const wish = (over: Partial<NoticeRow>): NoticeRow => ({
  id: `w${++n}`, kind: "kudos", title: "", body: "Happy birthday!", attribution: "", color: "purple", anonymous: false,
  authorEmail: "a@innovinlabs.com", authorName: "Asha Nair", toEmail: ME, occasion: "birthday",
  createdAt: "2026-12-14T04:00:00.000Z", ...over,
} as NoticeRow);

describe("wishes", () => {
  it("knows the two occasions", () => {
    expect(isOccasion("birthday")).toBe(true);
    expect(isOccasion("anniversary")).toBe(true);
    expect(isOccasion("wedding")).toBe(false);
    expect(isOccasion(null)).toBe(false);
  });

  it("groups a day's birthday wishes into one row, newest first, each sender once", () => {
    const rows = [
      wish({}),
      wish({ authorEmail: "b@innovinlabs.com", authorName: "Bala K", body: "Have a great one", createdAt: "2026-12-14T05:00:00.000Z" }),
      wish({ authorEmail: "a@innovinlabs.com", createdAt: "2026-12-14T06:00:00.000Z", body: "Again" }),
      wish({ authorEmail: "c@innovinlabs.com", authorName: "Chitra", body: "Cake time", createdAt: "2026-12-14T07:00:00.000Z" }),
    ];
    const [g, ...rest] = groupWishes(rows, ME, "2026-12-01T00:00:00.000Z");
    expect(rest).toHaveLength(0);
    expect(g.id).toBe("wishes-birthday-2026-12-14");
    expect(g.title).toBe("Chitra and 2 others wished you a happy birthday");
    expect(g.body).toBe("Cake time");
    expect(g.at).toBe("2026-12-14T07:00:00.000Z");
    expect(g.wishes.map((w) => w.from)).toEqual(["Chitra", "Bala K", "Asha Nair"]);
  });

  it("names one or two senders, and words anniversaries differently", () => {
    expect(groupWishes([wish({})], ME, "")[0].title).toBe("Asha wished you a happy birthday");
    const two = [wish({}), wish({ authorEmail: "b@innovinlabs.com", authorName: "Bala", createdAt: "2026-12-14T05:00:00.000Z" })];
    expect(groupWishes(two, ME, "")[0].title).toBe("Bala and Asha wished you a happy birthday");
    expect(groupWishes([wish({ occasion: "anniversary" })], ME, "")[0].title).toBe("Asha congratulated you on your work anniversary");
  });

  it("skips other people's wishes, plain kudos and anything before the window", () => {
    const rows = [wish({ toEmail: "x@innovinlabs.com" }), wish({ occasion: null }), wish({ createdAt: "2026-11-01T00:00:00.000Z" })];
    expect(groupWishes(rows, ME, "2026-12-01T00:00:00.000Z")).toEqual([]);
  });

  it("splits groups by IST day and occasion", () => {
    const rows = [wish({}), wish({ createdAt: "2026-12-14T19:00:00.000Z" }), wish({ occasion: "anniversary" })];
    expect(groupWishes(rows, ME, "").map((g) => g.id).sort()).toEqual(["wishes-anniversary-2026-12-14", "wishes-birthday-2026-12-14", "wishes-birthday-2026-12-15"]);
  });

  it("knows whether you already wished someone today", () => {
    const sent = [wish({ authorEmail: ME, toEmail: "b@innovinlabs.com" })];
    expect(isWished(sent, ME, "B@innovinlabs.com", "2026-12-14")).toBe(true);
    expect(isWished(sent, ME, "b@innovinlabs.com", "2026-12-15")).toBe(false);
    expect(alreadyWished(sent, ME, "b@innovinlabs.com", "birthday", "2026-12-14")).toBe(true);
    expect(alreadyWished(sent, ME, "b@innovinlabs.com", "anniversary", "2026-12-14")).toBe(false);
  });
});
