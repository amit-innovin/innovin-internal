import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { duplicateDraft, eventStatus, nudgeLabel, pinDate, popsUp, validItemId } from "@/lib/publish";

describe("publish helpers", () => {
  const NOW = Date.parse("2026-12-30T06:00:00Z");
  it("pops up only while important and pinned or recent", () => {
    expect(popsUp({ important: true, pinnedUntil: null, createdAt: "2026-12-20T06:00:00Z" }, "2026-12-30", NOW)).toBe(true);
    expect(popsUp({ important: true, pinnedUntil: null, createdAt: "2026-12-10T06:00:00Z" }, "2026-12-30", NOW)).toBe(false);
    expect(popsUp({ important: true, pinnedUntil: "2026-12-30", createdAt: "2026-11-01T06:00:00Z" }, "2026-12-30", NOW)).toBe(true);
    expect(popsUp({ important: true, pinnedUntil: "2026-12-29", createdAt: "2026-12-29T06:00:00Z" }, "2026-12-30", NOW)).toBe(false);
    expect(popsUp({ important: false, pinnedUntil: "2027-01-05", createdAt: "2026-12-30T06:00:00Z" }, "2026-12-30", NOW)).toBe(false);
  });
  it("turns pin chips into dates", () => {
    expect(pinDate("none", "2026-12-31", "2027-02-01")).toBe("");
    expect(pinDate("tomorrow", "2026-12-31", "")).toBe("2027-01-01");
    expect(pinDate("week", "2026-12-31", "")).toBe("2027-01-07");
    expect(pinDate("pick", "2026-12-31", "2027-02-01")).toBe("2027-02-01");
  });
  it("says an event's answers and the nudge button", () => {
    expect(eventStatus({ cancelled: false, past: false, going: 14, notGoing: 3, noAnswer: 13 })).toBe("14 going · 3 not going · 13 no answer");
    expect(eventStatus({ cancelled: false, past: true, going: 14, notGoing: 3, noAnswer: 13 })).toBe("14 went · 3 not going");
    expect(eventStatus({ cancelled: true, past: false, going: 1, notGoing: 0, noAnswer: 0 })).toBe("Cancelled");
    const day = (iso: string) => iso.slice(0, 10);
    expect(nudgeLabel(8, null, "2026-12-30", day)).toBe("Nudge the 8");
    expect(nudgeLabel(8, "2026-12-28T05:00:00Z", "2026-12-30", day)).toBe("Nudge the 8 again");
    expect(nudgeLabel(8, "2026-12-30T05:00:00Z", "2026-12-30", day)).toBe("Nudged today");
  });
  it("duplicates everything but the date, and checks ids", () => {
    expect(duplicateDraft({ title: "Lunch", time: "13:00", end: "", place: "Big room", cat: "social", body: "Bring a dish" })).toEqual({ title: "Lunch", date: "", time: "13:00", end: "", place: "Big room", cat: "social", body: "Bring a dish" });
    expect(validItemId("0b5a7c1e-1111-4222-8333-444455556666")).toBe(true);
    expect(validItemId("a b")).toBe(false);
    expect(validItemId("x".repeat(101))).toBe(false);
    expect(validItemId(5)).toBe(false);
  });
});

// Routes against an isolated JSON store.
const dir = mkdtempSync(path.join(tmpdir(), "publish-"));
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
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(`https://internal.example${url}`, {
    method, headers: { "Content-Type": "application/json", "x-forwarded-for": `10.3.0.${Math.floor(Math.random() * 250)}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const person = async (email: string, name: string) => {
  const { store } = await import("@/lib/store");
  await store.upsertEmployee({ email, name, picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: new Date().toISOString(), lastSeenAt: "" });
};

describe("announcements", () => {
  it("publishes Feed-only or important; admins see who read it, members don't; edit makes an important one pop up again", async () => {
    const { GET, POST } = await import("@/app/api/announcements/route");
    const { store } = await import("@/lib/store");
    await person("sana@innovinlabs.com", "Sana Nair");
    await person("dev@innovinlabs.com", "Dev Pillai");

    const quiet = await (await POST(req("/api/announcements", "POST", { title: "Snacks moved", body: "Pantry two", important: false }))).json();
    expect(quiet).toMatchObject({ important: false });
    expect((await POST(req("/api/announcements", "POST", { title: "Bad", body: "x", important: "yes" }))).status).toBe(400);
    const loud = await (await POST(req("/api/announcements", "POST", { title: "Office closed", body: "Friday" }))).json();
    expect(loud).toMatchObject({ important: true });
    await store.ackAnnouncement(loud.id, "sana@innovinlabs.com");

    const admin = await (await GET(req("/api/announcements", "GET"))).json() as { id: string; seenBy?: string[]; notYet?: string[] }[];
    expect(admin.find((a) => a.id === loud.id)).toMatchObject({ seen: 1, seenBy: ["Sana N."], notYet: ["Dev P."], lastNudged: null });
    expect(admin.find((a) => a.id === quiet.id)?.seenBy).toBeUndefined();
    role = "member";
    const member = await (await GET(req("/api/announcements", "GET"))).json() as { id: string }[];
    expect(member.find((a) => a.id === loud.id)).not.toHaveProperty("seenBy");
    expect((await POST(req("/api/announcements", "POST", { action: "edit", id: loud.id, title: "x", body: "y" }))).status).toBe(401);
    role = "admin";

    expect((await POST(req("/api/announcements", "POST", { action: "edit", id: loud.id, title: "Office closed Friday", body: "" }))).status).toBe(400);
    expect((await POST(req("/api/announcements", "POST", { action: "edit", id: "gone", title: "x", body: "y" }))).status).toBe(404);
    const edited = await (await POST(req("/api/announcements", "POST", { action: "edit", id: loud.id, title: "Office closed Friday", body: "And Monday" }))).json();
    expect(edited).toMatchObject({ title: "Office closed Friday", body: "And Monday" });
    expect(edited.editedAt).toBeTruthy();
    expect(edited).not.toHaveProperty("authorEmail");
    // Important: everyone sees it again.
    expect(await store.listAckedAnnouncementIds("sana@innovinlabs.com")).toEqual([]);
  });
});

describe("publish nudges", () => {
  it("nudges people who haven't read an important announcement once a day; the bell rings until they read it", async () => {
    const { POST } = await import("@/app/api/admin/publish-nudge/route");
    const { POST: publish } = await import("@/app/api/announcements/route");
    const { store } = await import("@/lib/store");
    const { feedFor } = await import("@/lib/notifications");
    await person("kiran@innovinlabs.com", "Kiran S");
    const a = await (await publish(req("/api/announcements", "POST", { title: "Wi-Fi password changes", body: "Monday" }))).json();
    const quiet = await (await publish(req("/api/announcements", "POST", { title: "Quiet", body: "x", important: false }))).json();

    role = "member";
    expect((await POST(req("/api/admin/publish-nudge", "POST", { kind: "announcement", id: a.id }))).status).toBe(401);
    role = "admin";
    expect((await POST(req("/api/admin/publish-nudge", "POST", { kind: "post", id: a.id }))).status).toBe(400);
    expect((await POST(req("/api/admin/publish-nudge", "POST", { kind: "announcement", id: "bad id" }))).status).toBe(400);
    expect((await POST(req("/api/admin/publish-nudge", "POST", { kind: "announcement", id: "missing" }))).status).toBe(404);
    const notShowing = await POST(req("/api/admin/publish-nudge", "POST", { kind: "announcement", id: quiet.id }));
    expect(notShowing.status).toBe(409);
    expect(await notShowing.json()).toMatchObject({ code: "not-showing" });

    const first = await POST(req("/api/admin/publish-nudge", "POST", { kind: "announcement", id: a.id }));
    expect(first.status).toBe(200);
    expect((await first.json()).nudged).toBeGreaterThan(0);
    const again = await POST(req("/api/admin/publish-nudge", "POST", { kind: "announcement", id: a.id }));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "already" });

    const bell = async () => (await feedFor({ email: "kiran@innovinlabs.com", grievances: [], now: Date.now() })).filter((n) => n.id.startsWith("nudge-ann-"));
    expect((await bell()).map((n) => [n.title, n.body])).toEqual([["1 announcement to read", "“Wi-Fi password changes”"]]);
    await store.ackAnnouncement(a.id, "kiran@innovinlabs.com");
    expect(await bell()).toEqual([]);
  });

  it("asks people who haven't answered an upcoming event, not those who have", async () => {
    const { POST } = await import("@/app/api/admin/publish-nudge/route");
    const { store } = await import("@/lib/store");
    const { feedFor } = await import("@/lib/notifications");
    await person("joel@innovinlabs.com", "Joel O");
    await person("neha@innovinlabs.com", "Neha T");
    const at = new Date().toISOString();
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const e = await store.addEvent({ id: "ev-lunch", title: "Christmas lunch", body: "", category: "social", startsAt: soon, location: "Big room", createdBy: ADMIN.email, createdAt: at });
    const old = await store.addEvent({ id: "ev-old", title: "Old", body: "", category: "social", startsAt: new Date(Date.now() - 86_400_000).toISOString(), location: "", createdBy: ADMIN.email, createdAt: at });
    await store.setRsvp(e.id, "r-neha", "neha@innovinlabs.com", false);

    const past = await POST(req("/api/admin/publish-nudge", "POST", { kind: "event", id: old.id }));
    expect(past.status).toBe(409);
    expect(await past.json()).toMatchObject({ code: "not-upcoming" });
    expect((await POST(req("/api/admin/publish-nudge", "POST", { kind: "event", id: e.id }))).status).toBe(200);

    const ring = async (email: string) => (await feedFor({ email, grievances: [], now: Date.now() })).filter((n) => n.id.startsWith("nudge-evt-"));
    expect((await ring("joel@innovinlabs.com")).map((n) => n.title)).toEqual(["Going to Christmas lunch?"]);
    expect(await ring("neha@innovinlabs.com")).toEqual([]);
    await store.setRsvp(e.id, "r-joel", "joel@innovinlabs.com", true);
    expect(await ring("joel@innovinlabs.com")).toEqual([]);
  });
});
