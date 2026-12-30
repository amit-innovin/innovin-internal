import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  dayRange, dayShort, excerpt, nextNineIST, parseShow, rosterCounts, rosterList, rupees, shortDeals, shortName, sortNeeds, validNeedId, waitedLong, waitLabel,
} from "@/lib/admin-today";

describe("admin today helpers", () => {
  it("shortens names, days and text", () => {
    expect(shortName("Sana Nair")).toBe("Sana N.");
    expect(shortName("  Priya  Ravi Kumar ")).toBe("Priya K.");
    expect(shortName("Dev")).toBe("Dev");
    expect(shortName("")).toBe("Someone");
    expect(dayShort("2026-12-31")).toBe("Thu 31 Dec");
    expect(dayRange("2026-12-31", "2027-01-01")).toBe("Thu 31 Dec – Fri 1 Jan");
    expect(dayRange("2026-12-31", "2026-12-31")).toBe("Thu 31 Dec");
    expect(excerpt("a\n  b   c")).toBe("a b c");
    expect(excerpt("x".repeat(100), 10)).toBe(`${"x".repeat(9)}…`);
    expect(rupees(237000)).toBe("₹2,370");
  });
  it("says how long something has waited, red from two days", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(waitLabel("2026-12-30T11:59:50Z", now)).toBe("1 m");
    expect(waitLabel("2026-12-30T11:30:00Z", now)).toBe("30 m");
    expect(waitLabel("2026-12-30T07:00:00Z", now)).toBe("5 h");
    expect(waitLabel("2026-12-28T11:00:00Z", now)).toBe("2 d");
    expect(waitedLong("2026-12-29T12:00:00Z", now)).toBe(false);
    expect(waitedLong("2026-12-28T12:00:00Z", now)).toBe(true);
  });
  it("orders cards: urgent first, then the board's order, then oldest", () => {
    const c = (id: string, kind: Parameters<typeof sortNeeds>[0][number]["kind"], urgent = false, since: string | null = null) => ({ id, kind, urgent, since });
    const sorted = sortNeeds([c("w", "wifi"), c("l2", "leave", false, "2026-12-30"), c("l1", "leave", false, "2026-12-29"), c("o", "snack", true), c("f", "fix")]);
    expect(sorted.map((x) => x.id)).toEqual(["o", "l1", "l2", "f", "w"]);
  });
  it("snoozes until 9 am IST tomorrow, whatever the time now", () => {
    expect(nextNineIST(Date.parse("2026-12-30T02:00:00Z"))).toBe("2026-12-31T03:30:00.000Z"); // 7:30 am IST
    expect(nextNineIST(Date.parse("2026-12-30T17:00:00Z"))).toBe("2026-12-31T03:30:00.000Z"); // 10:30 pm IST
    expect(nextNineIST(Date.parse("2026-12-30T19:00:00Z"))).toBe("2027-01-01T03:30:00.000Z"); // 12:30 am IST on the 31st
  });
  it("accepts only card ids it makes", () => {
    for (const ok of ["claims", "leave:abc-123", "wifi:meeting-room", "reconnect:a@innovinlabs.com", "nudge:all"]) expect(validNeedId(ok)).toBe(true);
    for (const bad of ["", "Leave:1", "x", "leave:", "leave:a b", "leave:<script>", 5, null, `leave:${"a".repeat(130)}`]) expect(validNeedId(bad)).toBe(false);
  });
  it("lists the team office, remote, leave, then not in, and counts each", () => {
    const people = [
      { name: "Zed", today: null }, { name: "Amy", today: "remote" as const }, { name: "Bo", today: "office" as const },
      { name: "Cy", today: "leave" as const }, { name: "Al", today: "office" as const },
    ];
    expect(rosterList(people, "all").map((p) => p.name)).toEqual(["Al", "Bo", "Amy", "Cy", "Zed"]);
    expect(rosterList(people, "out").map((p) => p.name)).toEqual(["Zed"]);
    expect(rosterCounts(people)).toEqual({ all: 5, office: 2, remote: 1, leave: 1, out: 1 });
    expect(parseShow("leave")).toBe("leave");
    expect(parseShow("nope")).toBe("all");
  });
  it("finds group deals still short", () => {
    const shelf = [{ id: "a", name: "Katli", min: 6, joined: 5 }, { id: "b", name: "Chips", min: null }, { id: "c", name: "Cake", min: 4, joined: 4 }, { id: "d", name: "Off", min: 3, joined: 0, offToday: true }];
    expect(shortDeals(shelf).map((x) => [x.id, x.missing])).toEqual([["a", 1]]);
  });
});

// Routes against an isolated JSON store, signed in as an admin.
const dir = mkdtempSync(path.join(tmpdir(), "admin-today-"));
vi.stubEnv("DATA_FILE", path.join(dir, "store.json"));
vi.stubEnv("DATABASE_URL", "");
vi.stubEnv("SESSION_SECRET", "test-secret");
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const ADMIN = { email: "admin@innovinlabs.com", name: "Admin" };
let role: "admin" | "member" = "admin";
vi.mock("@/lib/admin", () => ({
  currentActor: async () => ({ ...ADMIN, role }),
  requestActor: async () => ({ ...ADMIN, role }),
  isAdmin: async () => role === "admin",
}));
const req = (url: string, method: string, body: unknown) =>
  new NextRequest(`https://internal.example${url}`, { method, headers: { "Content-Type": "application/json", "x-forwarded-for": `10.2.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) });

describe("snooze route", () => {
  it("snoozes a card for this admin and Undo clears it; members and bad ids are refused", async () => {
    const { POST, DELETE } = await import("@/app/api/admin/snooze/route");
    const { store } = await import("@/lib/store");
    role = "member";
    expect((await POST(req("/api/admin/snooze", "POST", { id: "claims" }))).status).toBe(401);
    role = "admin";
    expect((await POST(req("/api/admin/snooze", "POST", { id: "Bad id!" }))).status).toBe(400);
    expect((await POST(req("/api/admin/snooze", "POST", {}))).status).toBe(400);
    const res = await POST(req("/api/admin/snooze", "POST", { id: "leave:abc" }));
    expect(res.status).toBe(200);
    const { until } = await res.json();
    expect(until).toMatch(/T03:30:00\.000Z$/);
    expect((await store.listSnoozes(ADMIN.email, new Date().toISOString())).map((z) => z.itemId)).toEqual(["leave:abc"]);
    expect((await DELETE(req("/api/admin/snooze", "DELETE", { id: "leave:abc" }))).status).toBe(200);
    expect(await store.listSnoozes(ADMIN.email, new Date().toISOString())).toEqual([]);
  });
});

describe("needs you", () => {
  it("one card per leave and fix request, with what the card needs; a snoozed card is left out", async () => {
    const { store } = await import("@/lib/store");
    const { needsYou } = await import("@/lib/admin-queue");
    const at = new Date().toISOString();
    await store.upsertEmployee({ email: "sana@innovinlabs.com", name: "Sana Nair", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: at, lastSeenAt: "" });
    await store.addAway({ id: "lv1", email: "sana@innovinlabs.com", type: "leave", leaveType: "cl", halfDay: false, days: 1, startDate: "2026-12-31", endDate: "2026-12-31", reason: "Family function", status: "pending", submitterRef: "r", decidedBy: null, decidedAt: null, createdAt: at });
    const cards = await needsYou(ADMIN.email);
    const leave = cards.find((c) => c.id === "leave:lv1");
    expect(leave).toMatchObject({ kind: "leave", title: "Sana N. · Casual leave · Thu 31 Dec", sub: "1 day · “Family function”", act: { type: "leave", id: "lv1", first: "Sana" } });
    await store.setSnooze({ email: ADMIN.email, itemId: "leave:lv1", until: new Date(Date.now() + 3_600_000).toISOString() }, at);
    expect((await needsYou(ADMIN.email)).some((c) => c.id === "leave:lv1")).toBe(false);
    // Another admin still sees it.
    expect((await needsYou("other@innovinlabs.com")).some((c) => c.id === "leave:lv1")).toBe(true);
  });
});

describe("nudge one person", () => {
  it("nudges someone not in once; refuses again, and refuses someone already marked", async () => {
    const { POST } = await import("@/app/api/admin/nudge-checkin/route");
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const at = new Date().toISOString();
    await store.upsertEmployee({ email: "kiran@innovinlabs.com", name: "Kiran S", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: at, lastSeenAt: "" });
    await store.upsertEmployee({ email: "meera@innovinlabs.com", name: "Meera K", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: at, lastSeenAt: "" });
    const { markDay } = await import("@/lib/days");
    expect(await markDay({ email: "meera@innovinlabs.com", date: todayIST(), mode: "remote", lat: null, lng: null, accuracyM: null })).toEqual({ ok: true });

    const first = await POST(req("/api/admin/nudge-checkin", "POST", { email: "kiran@innovinlabs.com" }));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ nudged: 1 });
    const again = await POST(req("/api/admin/nudge-checkin", "POST", { email: "Kiran@innovinlabs.com" }));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "already" });
    const marked = await POST(req("/api/admin/nudge-checkin", "POST", { email: "meera@innovinlabs.com" }));
    expect(marked.status).toBe(409);
    expect(await marked.json()).toMatchObject({ code: "marked" });
    expect((await POST(req("/api/admin/nudge-checkin", "POST", { email: "nobody@innovinlabs.com" }))).status).toBe(404);
    expect((await POST(req("/api/admin/nudge-checkin", "POST", { email: 5 }))).status).toBe(400);
    // Only Kiran was nudged.
    expect((await store.listCheckinNudges(todayIST())).map((n) => n.email)).toEqual(["kiran@innovinlabs.com"]);
  });
});
