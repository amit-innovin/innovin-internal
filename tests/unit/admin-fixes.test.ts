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

  it("lets admins mark remote with check-in and check-out times and logs the change", async () => {
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { addDays } = await import("@/lib/office-days");
    const { POST } = await import("@/app/api/admin/days/route");
    const day = addDays(todayIST(), -3);
    await store.upsertEmployee({ email: "q@innovinlabs.com", name: "Q", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: new Date().toISOString(), lastSeenAt: "" });
    const res = await POST(req("/api/admin/days", "POST", { email: "q@innovinlabs.com", date: day, mode: "remote", checkInTime: "09:30", checkOutTime: "18:15" }));
    expect(res.status).toBe(200);
    const saved = await store.getAttendance("q@innovinlabs.com", day);
    expect(saved).toMatchObject({ declaredMode: "remote", source: "admin" });
    expect(saved?.checkOutAt).toBeTruthy();
    const changes = await store.listAttendanceChanges("q@innovinlabs.com", 10);
    expect(changes[0]).toMatchObject({ date: day, to: "remote", kind: "admin" });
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
