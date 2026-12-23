import { describe, expect, it } from "vitest";
import { canTake, deviceLogViews, deviceView, filesByLog, handoverFrom, holderOf, inShow, isOverdue, logByDevice, matches, needsAttention, openReminder, overdueFirst, remindedToday, slotFileName, slotOf } from "@/lib/devices";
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
    // Only the holder returns it (as on the boards); the owner takes it over, or an admin checks it in.
    const asOwner = deviceView(phone, held, "lead@innovinlabs.com", name, now);
    expect(asOwner.me).toMatchObject({ owner: true, canTake: true, canReturn: false });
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

describe("history", () => {
  const entries = [log("4", "c@x", "taken", 9), log("3", "b@x", "taken", 7), log("2", "b@x", "returned", 5), log("1", "a@x", "taken", 3)];
  it("works out a hand-over from the log: who had it just before a take", () => {
    expect(handoverFrom(entries, "4")).toBe("b@x"); // c took it over from b
    expect(handoverFrom(entries, "3")).toBeNull(); // it was on the shelf
    expect(handoverFrom(entries, "2")).toBeNull(); // not a take
  });
  it("hides reminders, names the hand-over, and drops the email old takes wrote into the note", () => {
    const old = { ...log("5", "d@x", "taken", 10), note: "From c@x · Battery at 92%" };
    const views = deviceLogViews([log("6", "admin@x", "reminded", 11), old, ...entries], new Map(), name);
    expect(views.map((v) => v.id)).toEqual(["5", "4", "3", "2", "1"]);
    expect(views[0]).toMatchObject({ note: "Battery at 92%", from: "c" });
    expect(views[1]).toMatchObject({ from: "b" });
  });
  it("labels photos by the slot they were saved under, in slot order", () => {
    expect(slotOf(slotFileName(0))).toBe(0);
    expect(slotOf("Screen / sides.jpg")).toBe(2);
    expect(slotOf("photo-1.png")).toBeNull();
    const file = (id: string, n: string) => ({ id, deviceId: "d1", logId: "L", name: n, mime: "image/jpeg", size: 1, storage: "db" as const, key: "", createdAt: at(0) });
    const m = filesByLog([file("x", "Extra.jpg"), file("f", "Front.jpg"), file("o", "old.png"), file("b", "Back.jpg")]);
    expect(m.get("L")!.map((p) => p.id)).toEqual(["f", "b", "x", "o"]);
  });
});

describe("reminders", () => {
  const remind = (id: string, what: string, iso: string): DeviceLogRow => ({ id, deviceId: "d1", email: "admin@x", action: "reminded", note: what, at: iso });
  it("go out once per IST day", () => {
    // 23:00 IST on 3 Dec is 17:30 UTC; 00:30 IST on 4 Dec is 19:00 UTC.
    const sent = [remind("r", "return", "2026-12-03T17:30:00.000Z")];
    expect(remindedToday(sent, "return", Date.parse("2026-12-03T18:00:00.000Z"))).toBe("2026-12-03T17:30:00.000Z");
    expect(remindedToday(sent, "return", Date.parse("2026-12-03T19:00:00.000Z"))).toBeNull();
    expect(remindedToday(sent, "accept", Date.parse("2026-12-03T18:00:00.000Z"))).toBeNull();
  });
  it("stay open until the person acts on them", () => {
    expect(openReminder([remind("r", "return", at(6)), log("1", "b@x", "taken", 5)], "return")).toBe(at(6));
    expect(openReminder([log("2", "b@x", "returned", 7), remind("r", "return", at(6))], "return")).toBeNull();
    expect(openReminder([remind("r", "accept", at(6)), log("1", "admin@x", "owner-set", 5)], "accept")).toBe(at(6));
    expect(openReminder([log("2", "lead@x", "owner-accepted", 7), remind("r", "accept", at(6))], "accept")).toBeNull();
  });
});

describe("lists", () => {
  const now = Date.parse(at(6));
  const v = (over: Partial<DeviceRow>, held: DeviceLogRow[], viewer = "c@innovinlabs.com") => deviceView({ ...phone, ...over }, held, viewer, name, now);
  const free = v({ id: "a", name: "Free one" }, []);
  const out = v({ id: "b", name: "Out one" }, [log("1", "b@innovinlabs.com", "taken", 5)]);
  const late = deviceView({ ...phone, id: "c", name: "Late one" }, [log("1", "b@innovinlabs.com", "taken", 0)], "c@innovinlabs.com", name, Date.parse(at(0)) + 30 * 3_600_000);
  const mine = v({ id: "d" }, [log("1", "c@innovinlabs.com", "taken", 5)]);
  const lost = v({ id: "e", status: "lost" }, []);
  it("filters as the chips say", () => {
    expect([free, out, mine, lost].filter((d) => inShow(d, "free")).map((d) => d.id)).toEqual(["a"]);
    expect([free, out, mine].filter((d) => inShow(d, "out")).map((d) => d.id)).toEqual(["b"]);
    expect([free, out, mine].filter((d) => inShow(d, "mine")).map((d) => d.id)).toEqual(["d"]);
    expect([free, late].filter((d) => inShow(d, "overdue")).map((d) => d.id)).toEqual(["c"]);
  });
  it("needs attention: damaged or lost, or nobody accountable yet", () => {
    expect(needsAttention(free)).toBe(false);
    expect(needsAttention(lost)).toBe(true);
    expect(needsAttention(v({ status: "damaged" }, []))).toBe(true);
    expect(needsAttention(v({ ownerEmail: null }, []))).toBe(true);
    expect(needsAttention(v({ ownerAccepted: false }, []))).toBe(true);
    expect(needsAttention(v({ kind: "personal", ownerAccepted: true }, []))).toBe(false);
  });
  it("puts devices out over a day first and searches names, teams and people", () => {
    expect(overdueFirst([free, late, out]).map((d) => d.id)).toEqual(["c", "a", "b"]);
    expect(matches(out, "B")).toBe(true); // who has it
    expect(matches(free, "qa")).toBe(true); // team
    expect(matches(free, "lead")).toBe(true); // owner
    expect(matches(free, "nothing")).toBe(false);
  });
});
