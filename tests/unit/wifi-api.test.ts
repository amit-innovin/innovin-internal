import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "wifi-api-"));
vi.stubEnv("DATA_FILE", path.join(dir, "store.json"));
vi.stubEnv("SESSION_SECRET", "test-wifi-session-secret");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function authedReq(url: string, method: string, body: unknown, token: string) {
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": "127.0.0.9",
      cookie: `innovin_user=${encodeURIComponent(token)}`,
    },
    body: JSON.stringify(body),
  });
}

describe("/api/wifi validation and auto-report follow-up", () => {
  beforeEach(() => vi.resetModules());

  it("validates manual reports, allows sub-30 auto-reports, and lets only the sender add where they are", async () => {
    const { createUserSession } = await import("@/lib/auth");
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { PATCH, POST } = await import("@/app/api/wifi/route");

    const today = todayIST();
    const tokenA = createUserSession({ email: "a@innovinlabs.com", name: "User A" })!;
    const tokenB = createUserSession({ email: "b@innovinlabs.com", name: "User B" })!;
    await store.markDay({
      id: "att-a",
      email: "a@innovinlabs.com",
      date: today,
      checkInAt: new Date().toISOString(),
      checkOutAt: null,
      lat: null,
      lng: null,
      accuracyM: null,
      declaredMode: "office",
      source: "self",
    });
    // B is checked in too, so B's refused edit below is about whose report it is, not attendance.
    await store.markDay({
      id: "att-b",
      email: "b@innovinlabs.com",
      date: today,
      checkInAt: new Date().toISOString(),
      checkOutAt: null,
      lat: null,
      lng: null,
      accuracyM: null,
      declaredMode: "office",
      source: "self",
    });

    // Manual report without measured speed requires area and >= 5 char note.
    const badManual = await POST(authedReq("/api/wifi", "POST", { quality: "poor", area: null, note: "hi" }, tokenA));
    expect(badManual.status).toBe(400);

    // Sub-30 Mbps auto-report succeeds without an area. It's saved under the sender's email,
    // which is never sent back.
    const auto = await POST(authedReq("/api/wifi", "POST", { quality: "poor", downMbps: 18.4, upMbps: 4.1, area: null, note: "Auto-reported: download below 30 Mbps" }, tokenA));
    expect(auto.status).toBe(200);
    const created = (await auto.json()) as { id: string; area: string | null; status: string };
    expect(created).toMatchObject({ area: null, status: "new" });
    expect(JSON.stringify(created)).not.toContain("@innovinlabs.com");
    expect((await store.listWifi(10))[0].email).toBe("a@innovinlabs.com");

    // Another signed-in, checked-in user cannot change it, even knowing its id.
    const wrongUser = await PATCH(authedReq("/api/wifi", "PATCH", { id: created.id, area: "Pantry", note: "Stolen edit" }, tokenB));
    expect(wrongUser.status).toBe(403);

    // Same user can enrich area and note cleanly.
    const updated = await PATCH(authedReq("/api/wifi", "PATCH", { id: created.id, area: "Meeting room", note: "Drops on Meet calls" }, tokenA));
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ id: created.id, area: "Meeting room", note: "Drops on Meet calls", downMbps: 18.4 });

    // Only one report exists in store (enriched, not duplicated).
    expect(await store.listWifi(10)).toHaveLength(1);
  });
});
