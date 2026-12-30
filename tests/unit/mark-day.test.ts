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

  it("allows remote check-in today without coordinates, but tea & snacks stay office-only", async () => {
    const { daysView, markDay } = await import("@/lib/days");
    const { inOfficeToday } = await import("@/lib/snack-times");
    const { todayIST } = await import("@/lib/time");
    const today = todayIST();
    const res = await markDay({ email: "remote@innovinlabs.com", date: today, mode: "remote", lat: null, lng: null, accuracyM: null });
    expect(res).toEqual({ ok: true });
    expect(await inOfficeToday("remote@innovinlabs.com", today)).toBe(false);
    const view = await daysView("remote@innovinlabs.com", today.slice(0, 7));
    expect(view.me).toMatchObject({ mode: "remote", source: "self", checkedOut: false });
    expect(view.days.find((d) => d.date === today)?.mode).toBe("remote");
    expect(view.summary.done).toBe(0);
    expect(view.around.inToday.names).toEqual([]);
  });

  it("lets a member check in remotely and check out once without logging a check-out time", async () => {
    const { daysView, markDay } = await import("@/lib/days");
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const today = todayIST();
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "out", lat: null, lng: null, accuracyM: null })).toMatchObject({ ok: false, status: 409, code: "not-checked-in" });
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "remote", lat: null, lng: null, accuracyM: null })).toEqual({ ok: true });
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "out", lat: null, lng: null, accuracyM: null })).toEqual({ ok: true });
    expect(await markDay({ email: "r@innovinlabs.com", date: today, mode: "out", lat: null, lng: null, accuracyM: null })).toMatchObject({ ok: false, status: 409, code: "already-checked-out" });
    const view = await daysView("r@innovinlabs.com", today.slice(0, 7));
    expect(view.me).toMatchObject({ mode: "remote", checkedOut: true });
    expect(view.me).not.toHaveProperty("checkOutAt");
    expect(view.days.find((d) => d.date === today)?.checkedOut).toBe(true);
    expect(await store.getAttendance("r@innovinlabs.com", today)).toMatchObject({ checkedOut: true, checkOutAt: null });

    const { attendanceStatus } = await import("@/lib/today");
    const status = await attendanceStatus("r@innovinlabs.com", null);
    expect(status.me).toMatchObject({ checkedIn: false, checkedOut: true, location: "remote" });
    expect(status.me).not.toHaveProperty("checkOutAt");
  });

  it("keeps the office answer, never the position", async () => {
    const { markDay } = await import("@/lib/days");
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    expect(await markDay({ email: "pos@innovinlabs.com", date: todayIST(), mode: "office", lat: 12.9352, lng: 77.6241, accuracyM: 20 })).toEqual({ ok: true });
    expect(await store.getAttendance("pos@innovinlabs.com", todayIST())).toMatchObject({ declaredMode: "office", lat: null, lng: null, accuracyM: null });
  });

  it("going remote takes open tea and snack orders back, and stays remote on every device", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T06:30:00Z") }); // Wed 12:00 IST
    try {
      const { daysView, markDay } = await import("@/lib/days");
      const { store } = await import("@/lib/store");
      const { pickRef } = await import("@/lib/today-orders");
      const email = "leaver@innovinlabs.com", date = "2026-12-09";
      const go = (mode: "office" | "remote") => markDay({ email, date, mode, lat: null, lng: null, accuracyM: null });
      const order = async () => {
        await store.setTeaAnswer(date, "pm", email, true);
        await store.setSnackPick(date, pickRef(email), "samosa");
      };
      const left = async () => ({ tea: (await store.listTeaAnswers(date)).length, picks: (await store.listSnackPicks(date)).length });
      await go("remote");
      expect((await daysView(email, "2026-12")).canAutoCheckInToday).toBe(true); // started remote: arriving still marks you in
      await go("office");
      await order();
      expect(await go("remote")).toEqual({ ok: true, dropped: { tea: true, snack: true } });
      expect(await left()).toEqual({ tea: 0, picks: 0 });
      expect((await daysView(email, "2026-12")).canAutoCheckInToday).toBe(false);

      // Once the round has closed and the order is in, it stands.
      await go("office");
      await order();
      vi.setSystemTime(new Date("2026-12-09T10:05:00Z")); // 15:35 IST
      expect(await go("remote")).toEqual({ ok: true });
      expect(await left()).toEqual({ tea: 1, picks: 1 });
    } finally { vi.useRealTimers(); }
  });

  it("marking yourself in withdraws an ask to be marked in today", async () => {
    const { markDay } = await import("@/lib/days");
    const { store } = await import("@/lib/store");
    const { todayIST } = await import("@/lib/time");
    const email = "asked@innovinlabs.com", date = todayIST();
    await store.addFixRequest({ id: "ask-1", email, date, from: null, to: "office", reason: "location", status: "pending", note: "", decidedBy: null, decidedAt: null, createdAt: new Date().toISOString() });
    await markDay({ email, date, mode: "office", lat: null, lng: null, accuracyM: null });
    expect((await store.getFixRequest("ask-1"))?.status).toBe("withdrawn");
  });
});
