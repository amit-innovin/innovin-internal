import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterAll, describe, expect, it, vi } from "vitest";

// markDay against an isolated JSON store file.
const dir = mkdtempSync(path.join(tmpdir(), "markday-"));
vi.stubEnv("DATA_FILE", path.join(dir, "store.json"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("markDay remote & check-out", () => {
  it("refuses an office fix for a past day the office was closed", async () => {
    const { markDay } = await import("@/lib/days");
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const { addDays } = await import("@/lib/office-days");
    const yesterday = addDays(todayIST(), -1);
    await store.addClosedDay({ date: yesterday, reason: "Maintenance", createdBy: "admin", createdAt: new Date().toISOString() });
    const result = await markDay({ email: "a@innovinlabs.com", date: yesterday, mode: "office", lat: null, lng: null, accuracyM: null });
    expect(result).toMatchObject({ ok: false, status: 409, code: "closed" });
    // Members don't fix past days at all any more (owner ruling): an admin does.
    expect(await markDay({ email: "a@innovinlabs.com", date: yesterday, mode: null, lat: null, lng: null, accuracyM: null })).toMatchObject({ ok: false, status: 403, code: "locked" });
  });

  it("allows remote check-in today without coordinates and does not count it toward office days", async () => {
    const { daysView, markDay } = await import("@/lib/days");
    const { todayIST } = await import("@/lib/time");
    const today = todayIST();
    const res = await markDay({ email: "remote@innovinlabs.com", date: today, mode: "remote", lat: null, lng: null, accuracyM: null });
    expect(res).toEqual({ ok: true });
    const view = await daysView("remote@innovinlabs.com", today.slice(0, 7));
    expect(view.me).toMatchObject({ mode: "remote", source: "self", checkOutAt: null });
    expect(view.days.find((d) => d.date === today)?.mode).toBe("remote");
    expect(view.summary.done).toBe(0);
    expect(view.around.inToday.names).toEqual([]);
  });

  it("lets a member check in remotely and check out once", async () => {
    const { daysView, markDay } = await import("@/lib/days");
    const { todayIST } = await import("@/lib/time");
    const today = todayIST();
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "out", lat: null, lng: null, accuracyM: null })).toMatchObject({ ok: false, status: 409, code: "not-checked-in" });
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "remote", lat: null, lng: null, accuracyM: null })).toEqual({ ok: true });
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "out", lat: null, lng: null, accuracyM: null })).toEqual({ ok: true });
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "out", lat: null, lng: null, accuracyM: null })).toMatchObject({ ok: false, status: 409, code: "already-checked-out" });
    const view = await daysView("r@innovinlabs.com", today.slice(0, 7));
    expect(view.me?.mode).toBe("remote");
    expect(view.me?.checkOutAt).toBeTruthy();
  });
});
