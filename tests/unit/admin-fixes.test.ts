import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Admin routes against an isolated JSON store file, with the caller signed in as an admin.
const dir = mkdtempSync(path.join(tmpdir(), "admin-fixes-"));
vi.stubEnv("DATA_FILE", path.join(dir, "store.json"));
vi.stubEnv("DATABASE_URL", "");
vi.stubEnv("SESSION_SECRET", "test-secret");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ADMIN = { email: "admin@innovinlabs.com", name: "Admin" };
vi.mock("@/lib/admin", () => ({
  currentActor: async () => ({ ...ADMIN, role: "admin" }),
  requestActor: async () => ({ ...ADMIN, role: "admin" }),
  isAdmin: async () => true,
}));

let cookie = "";
beforeAll(async () => {
  const { createUserSession, USER_COOKIE } = await import("@/lib/auth");
  cookie = `${USER_COOKIE}=${createUserSession(ADMIN)}`;
});
const req = (url: string, method: string, body: unknown) =>
  new NextRequest(`https://internal.example${url}`, { method, headers: { cookie, "Content-Type": "application/json", "x-forwarded-for": `10.1.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) });

describe("admin day fixes", () => {
  it("refuses to mark someone in the office on a day the office was closed", async () => {
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { addDays } = await import("@/lib/office-days");
    const { POST } = await import("@/app/api/admin/days/route");
    const day = addDays(todayIST(), -2);
    await store.upsertEmployee({ email: "p@innovinlabs.com", name: "P", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: new Date().toISOString(), lastSeenAt: "" });
    await store.addClosedDay({ date: day, reason: "Diwali", createdBy: ADMIN.email, createdAt: new Date().toISOString() });
    const res = await POST(req("/api/admin/days", "POST", { email: "p@innovinlabs.com", date: day, mode: "office" }));
    expect(res.status).toBe(409);
    expect(await store.getAttendance("p@innovinlabs.com", day)).toBeFalsy();
    // Clearing a closed day is still fine.
    expect((await POST(req("/api/admin/days", "POST", { email: "p@innovinlabs.com", date: day, mode: "none" }))).status).toBe(200);
  });

  it("lets admins mark remote with check-in time and never logs a check-out time", async () => {
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { addDays } = await import("@/lib/office-days");
    const { POST } = await import("@/app/api/admin/days/route");
    const day = addDays(todayIST(), -3);
    await store.upsertEmployee({ email: "q@innovinlabs.com", name: "Q", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: new Date().toISOString(), lastSeenAt: "" });
    const res = await POST(req("/api/admin/days", "POST", { email: "q@innovinlabs.com", date: day, mode: "remote", checkInTime: "09:30", checkOutTime: "18:15" }));
    expect(res.status).toBe(200);
    const saved = await store.getAttendance("q@innovinlabs.com", day);
    expect(saved).toMatchObject({ declaredMode: "remote", source: "admin", checkOutAt: null, checkedOut: false });
    const changes = await store.listAttendanceChanges("q@innovinlabs.com", 10);
    expect(changes[0]).toMatchObject({ date: day, to: "remote", kind: "admin" });
  });
});

describe("tea and snacks check-in gating", () => {
  it("allows remote check-in without office location to answer tea and pick today's snack", async () => {
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { markDay } = await import("@/lib/days");
    const { PATCH: patchSnacks } = await import("@/app/api/snacks/route");
    const { POST: postTea } = await import("@/app/api/tea/route");
    const today = todayIST();
    await store.addSnack({ id: "cookie", name: "Cookie", note: "", status: "shelf", orderedAt: null, createdAt: new Date().toISOString() });
    await store.setSetting("snackTea", { amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58", orderAt: "23:59" });
    try {
      const deniedSnack = await patchSnacks(req("/api/snacks", "PATCH", { id: "cookie", action: "pick" }));
      expect(deniedSnack.status).toBe(403);
      expect(await deniedSnack.json()).toMatchObject({ code: "not-checked-in" });

      const deniedTea = await postTea(req("/api/tea", "POST", { round: "am", going: true }));
      expect(deniedTea.status).toBe(403);
      expect(await deniedTea.json()).toMatchObject({ code: "not-checked-in" });

      expect(await markDay({ email: ADMIN.email, date: today, mode: "remote", lat: null, lng: null, accuracyM: null })).toEqual({ ok: true });

      const okTea = await postTea(req("/api/tea", "POST", { round: "am", going: true }));
      expect(okTea.status).toBe(200);
      expect(await okTea.json()).toMatchObject({ mine: true });

      const okSnack = await patchSnacks(req("/api/snacks", "PATCH", { id: "cookie", action: "pick" }));
      expect(okSnack.status).toBe(200);
      expect((await okSnack.json()).today.mine).toBe("cookie");
    } finally {
      await store.setSnackStatus("cookie", "dismissed", null);
      await store.setSetting("snackTea", { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "12:00" });
    }
  });
});

describe("snack order Undo", () => {
  it("puts each item back to when it was last ordered and leaves items marked one by one alone", async () => {
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { keyedRef } = await import("@/lib/submitter");
    const { PATCH } = await import("@/app/api/snacks/route");
    const earlier = "2026-11-12T06:00:00.000Z";
    const snack = (id: string, orderedAt: string | null) => store.addSnack({ id, name: id, note: "", status: "shelf", orderedAt, createdAt: new Date().toISOString() });
    await snack("chips", earlier);
    await snack("nuts", null);
    await snack("tea", null);
    const today = todayIST();
    await store.setSnackPick(today, keyedRef("snackpick", "x@innovinlabs.com"), "chips");
    await store.setSnackPick(today, keyedRef("snackpick", "y@innovinlabs.com"), "nuts");

    // Tea is marked ordered on its own first.
    expect((await PATCH(req("/api/snacks", "PATCH", { id: "tea", action: "ordered" }))).status).toBe(200);
    const teaAt = (await store.getSnack("tea"))!.orderedAt;
    expect(teaAt).not.toBeNull();

    expect((await PATCH(req("/api/snacks", "PATCH", { action: "order-placed" }))).status).toBe(200);
    expect((await store.getSnack("chips"))!.orderedAt).not.toBe(earlier);

    expect((await PATCH(req("/api/snacks", "PATCH", { action: "order-undo" }))).status).toBe(200);
    expect((await store.getSnack("chips"))!.orderedAt).toBe(earlier);
    expect((await store.getSnack("nuts"))!.orderedAt).toBeNull();
    expect((await store.getSnack("tea"))!.orderedAt).toBe(teaAt);
  });
});

describe("notices validation", () => {
  it("rejects nonexistent December calendar dates cleanly with 400", async () => {
    const { POST } = await import("@/app/api/notices/route");
    const res = await POST(req("/api/notices", "POST", { kind: "poll", title: "Lunch?", options: ["A", "B"], closesOn: "2026-12-32" }));
    expect(res.status).toBe(400);
  });

  it("ignores a project field on notes: teams come from Zoho, not from posts", async () => {
    const { store } = await import("@/lib/store");
    const { POST } = await import("@/app/api/notices/route");
    const ok = await POST(req("/api/notices", "POST", { kind: "quote", body: "Shipped checkout v2", color: "purple", anonymous: false, project: 42 }));
    expect(ok.status).toBe(201);
    const saved = (await store.listNotices(10)).find((n) => n.body === "Shipped checkout v2");
    expect(saved?.project ?? null).toBeNull();
  });
});

describe("admin check-in nudge", () => {
  it("nudges everyone not checked in once per day and clears their reminder once they check in", async () => {
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { markDay } = await import("@/lib/days");
    const { adminOverview } = await import("@/lib/admin-view");
    const { feedFor } = await import("@/lib/notifications");
    const { POST } = await import("@/app/api/admin/nudge-checkin/route");

    const today = todayIST();
    const emp = (email: string, name: string) =>
      store.upsertEmployee({ email, name, picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: new Date().toISOString(), lastSeenAt: "" });
    await emp("admin@innovinlabs.com", "Admin User");
    await emp("notin@innovinlabs.com", "Not In");
    await emp("checkedin@innovinlabs.com", "Checked In");
    await emp("onleave@innovinlabs.com", "On Leave");
    await emp("former@innovinlabs.com", "Former");
    await store.setLeftOn("former@innovinlabs.com", "2026-11-01");
    await store.addAway({ id: "leave-nudge", email: "onleave@innovinlabs.com", type: "leave", leaveType: "cl", halfDay: false, days: 1, startDate: today, endDate: today, reason: "", status: "approved", submitterRef: "anon", decidedBy: ADMIN.email, decidedAt: new Date().toISOString(), createdAt: new Date().toISOString() });
    await markDay({ email: "admin@innovinlabs.com", date: today, mode: "remote", lat: null, lng: null, accuracyM: null });
    await markDay({ email: "checkedin@innovinlabs.com", date: today, mode: "remote", lat: null, lng: null, accuracyM: null });

    // Earlier tests in this file added p@ and q@ with only past-day marks, so notin@, p@, and q@ are unchecked in today.
    const first = await POST(req("/api/admin/nudge-checkin", "POST", {}));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ nudged: 3, already: 0, total: 3, pushed: 0 });

    // Second click doesn't re-nudge anyone already nudged today.
    const second = await POST(req("/api/admin/nudge-checkin", "POST", {}));
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ nudged: 0, already: 3, total: 3, pushed: 0 });

    const ov = await adminOverview();
    expect(ov.people.find((p) => p.email === "notin@innovinlabs.com")?.checkinNudged).toBe(true);
    expect(ov.people.find((p) => p.email === "checkedin@innovinlabs.com")?.checkinNudged).toBe(false);
    expect(ov.people.find((p) => p.email === "onleave@innovinlabs.com")?.checkinNudged).toBe(false);
    expect(ov.people.find((p) => p.email === "former@innovinlabs.com")?.checkinNudged).toBe(false);

    // Unchecked-in recipient sees the reminder notification until they check in.
    const before = await feedFor({ email: "notin@innovinlabs.com", grievances: [], now: Date.now() });
    expect(before.some((n) => n.kind === "checkin" && n.title === "Reminder to check in" && n.href === "/")).toBe(true);

    await markDay({ email: "notin@innovinlabs.com", date: today, mode: "remote", lat: null, lng: null, accuracyM: null });
    const after = await feedFor({ email: "notin@innovinlabs.com", grievances: [], now: Date.now() });
    expect(after.some((n) => n.kind === "checkin")).toBe(false);
  });
});

describe("member feed isolation", () => {
  it("keeps admin moderation flags and event going counts out of /api/feed", async () => {
    const { store } = await import("@/lib/store");
    const { GET } = await import("@/app/api/feed/route");
    await store.addEvent({
      id: "ev-admin-isolated",
      title: "Team Lunch",
      body: "",
      category: "social",
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      location: "Patio",
      createdBy: "admin",
      createdAt: new Date().toISOString(),
    });
    const res = await GET(new NextRequest("https://internal.example/api/feed", { headers: { cookie } }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.canModerate).toBeUndefined();
    const ev = data.posts.find((p: { id: string }) => p.id === "ev-admin-isolated");
    expect(ev).toBeDefined();
    expect(ev.going).toBeUndefined();
  });
});

describe("fix request outcomes reach the member", () => {
  it("rings once a fix is decided: the note when declined, nothing extra when approved", async () => {
    const { store } = await import("@/lib/store");
    const { feedFor } = await import("@/lib/notifications");
    const now = new Date().toISOString();
    const email = "fixer@innovinlabs.com";
    const row = (id: string, date: string) => ({ id, email, date, from: null, to: "office" as const, reason: "forgot" as const, status: "pending" as const, note: "", decidedBy: null, decidedAt: null, createdAt: now });
    await store.addFixRequest(row("fx-a", "2026-12-08"));
    await store.addFixRequest(row("fx-b", "2026-12-09"));
    await store.addFixRequest(row("fx-c", "2026-12-10"));
    await store.decideFixRequest("fx-a", "pending", { status: "declined", note: "Not in the log", decidedBy: ADMIN.email, decidedAt: now });
    await store.decideFixRequest("fx-b", "pending", { status: "approved", note: "", decidedBy: ADMIN.email, decidedAt: now });
    const items = await feedFor({ email, grievances: [], now: Date.now() });
    const fixes = items.filter((n) => n.kind === "fix");
    expect(fixes).toHaveLength(2);
    expect(fixes.find((n) => n.id === "fix-fx-a-declined")).toMatchObject({ title: "Your fix for Tue 8 Dec wasn't approved", body: "Not in the log", href: "/days" });
    expect(fixes.find((n) => n.id === "fix-fx-b-approved")).toMatchObject({ title: "Your fix for Wed 9 Dec was approved", body: "" });
  });
});
