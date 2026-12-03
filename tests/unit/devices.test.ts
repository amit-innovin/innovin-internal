import { describe, expect, it } from "vitest";
import { canTake, deviceView, holderOf, isOverdue, logByDevice } from "@/lib/devices";
import type { DeviceLogRow, DeviceRow } from "@/lib/types";

const at = (h: number) => new Date(Date.UTC(2026, 11, 3, h)).toISOString();
const log = (id: string, email: string, action: DeviceLogRow["action"], h: number, deviceId = "d1"): DeviceLogRow => ({ id, deviceId, email, action, note: "", at: at(h) });
const phone: DeviceRow = { id: "d1", kind: "company", name: "iPhone 15 – QA", model: "iPhone 15", serial: "SN1", team: "QA", ownerEmail: "lead@innovinlabs.com", ownerAccepted: true, status: "ok", note: "", createdBy: "admin@innovinlabs.com", createdAt: at(0), updatedAt: at(0) };
const name = (e: string) => e.split("@")[0];

describe("holderOf", () => {
  it("is whoever signed it out last and hasn't returned it", () => {
    expect(holderOf([log("2", "b@x", "taken", 5), log("1", "a@x", "taken", 3)])).toEqual({ email: "b@x", since: at(5) });
    expect(holderOf([log("3", "b@x", "returned", 6), log("2", "b@x", "taken", 5)])).toBeNull();
    expect(holderOf([log("4", "a@x", "reported", 7), log("2", "b@x", "taken", 5)])).toEqual({ email: "b@x", since: at(5) });
    expect(holderOf([])).toBeNull();
  });
});

describe("overdue and availability", () => {
  it("is overdue after 24 hours out", () => {
    expect(isOverdue({ email: "a@x", since: at(0) }, Date.parse(at(23)))).toBe(false);
    expect(isOverdue({ email: "a@x", since: at(0) }, Date.parse(at(0)) + 25 * 3_600_000)).toBe(true);
    expect(isOverdue(null, Date.now())).toBe(false);
  });
  it("lost or retired devices can't be signed out; damaged ones can; personal ones never", () => {
    expect(canTake(phone)).toBe(true);
    expect(canTake({ ...phone, status: "damaged" })).toBe(true);
    expect(canTake({ ...phone, status: "lost" })).toBe(false);
    expect(canTake({ ...phone, status: "retired" })).toBe(false);
    expect(canTake({ ...phone, kind: "personal" })).toBe(false);
  });
});

describe("deviceView", () => {
  const now = Date.parse(at(6));
  it("shows the holder and what the viewer can do", () => {
    const held = [log("2", "b@innovinlabs.com", "taken", 5)];
    const asHolder = deviceView(phone, held, "B@innovinlabs.com", name, now);
    expect(asHolder.holder).toEqual({ email: "b@innovinlabs.com", name: "b", since: at(5), overdue: false });
    expect(asHolder.me).toEqual({ owner: false, holder: true, mustAccept: false, canTake: false, canReturn: true });
    const asOwner = deviceView(phone, held, "lead@innovinlabs.com", name, now);
    expect(asOwner.me).toMatchObject({ owner: true, canTake: true, canReturn: true });
    const asOther = deviceView(phone, held, "c@innovinlabs.com", name, now);
    expect(asOther.me).toMatchObject({ canTake: true, canReturn: false });
  });
  it("an owner who hasn't accepted must accept, and can't check it in for others yet", () => {
    const v = deviceView({ ...phone, ownerAccepted: false }, [log("2", "b@innovinlabs.com", "taken", 5)], "lead@innovinlabs.com", name, now);
    expect(v.owner).toEqual({ email: "lead@innovinlabs.com", name: "lead", accepted: false });
    expect(v.me).toMatchObject({ mustAccept: true, canReturn: false });
  });
  it("groups a log by device, keeping newest first", () => {
    const m = logByDevice([log("3", "a@x", "returned", 9, "d2"), log("2", "a@x", "taken", 8), log("1", "a@x", "taken", 7, "d2")]);
    expect(m.get("d2")!.map((l) => l.id)).toEqual(["3", "1"]);
    expect(m.get("d1")!.map((l) => l.id)).toEqual(["2"]);
  });
});
