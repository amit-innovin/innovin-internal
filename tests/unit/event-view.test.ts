import { describe, expect, it } from "vitest";
import { eventViews, shortName } from "@/lib/event-view";
import type { EmployeeRow, EventRow, RsvpRow } from "@/lib/types";

const emp = (email: string, name: string, leftOn: string | null = null) => ({ email, name, picture: "", role: "member", joinedOn: null, stepsOffset: 0, leftOn }) as unknown as EmployeeRow;
const event: EventRow = { id: "e1", title: "Lunch", body: "", category: "social", startsAt: "2026-12-18T07:30:00.000Z", location: "Terrace", createdBy: "hr@innovinlabs.com", createdAt: "2026-12-10T00:00:00.000Z" };
const rsvp = (email: string | null, going: boolean, ref = `ref-${email}`, createdAt = "2026-12-11T00:00:00.000Z"): RsvpRow => ({ eventId: "e1", submitterRef: ref, email, going, createdAt });
const employees = [emp("me@innovinlabs.com", "Amit Jaison"), emp("priya@innovinlabs.com", "Priya Raman"), emp("dev@innovinlabs.com", "Dev"), emp("hr@innovinlabs.com", "Hema R"), emp("gone@innovinlabs.com", "Old Timer", "2026-01-01")];
const base = { events: [event], employees, viewer: "me@innovinlabs.com", viewerRef: "ref-me@innovinlabs.com", admin: false, now: Date.parse("2026-12-15T00:00:00Z"), inCalendar: new Set<string>() };

describe("event view", () => {
  it("shortens names", () => {
    expect(shortName("Priya Raman", "p@x")).toBe("Priya R.");
    expect(shortName("Dev", "d@x")).toBe("Dev");
    expect(shortName("", "anil.t@x")).toBe("Anil");
    expect(shortName("anil.t@innovinlabs.com", "anil.t@innovinlabs.com")).toBe("Anil");
  });

  it("lists going, not going and no answer by name, you first, never emails", () => {
    const [v] = eventViews({ ...base, detail: true, rsvps: [rsvp("priya@innovinlabs.com", true), rsvp("me@innovinlabs.com", true), rsvp("dev@innovinlabs.com", false)] });
    expect(v.answer).toBe("yes");
    expect(v.mine).toBe(true);
    expect(v.going).toBe(2);
    expect(v.me).toBe("Amit J.");
    expect(v.faces).toEqual([{ name: "Amit J.", pic: expect.objectContaining({ kind: "initials" }), me: true }, { name: "Priya R.", pic: expect.objectContaining({ kind: "initials" }) }]);
    expect(v.people).toEqual({ going: [{ name: "Amit J.", pic: expect.objectContaining({ kind: "initials" }), me: true }, { name: "Priya R.", pic: expect.objectContaining({ kind: "initials" }) }], notGoing: [{ name: "Dev", pic: expect.objectContaining({ kind: "initials" }) }], noAnswer: [{ name: "Hema R.", pic: expect.objectContaining({ kind: "initials" }) }] });
    expect(v.postedBy).toBe("Hema R.");
    expect(JSON.stringify(v)).not.toContain("@innovinlabs.com");
  });

  it("keeps one answer per person, the latest", () => {
    const [v] = eventViews({ ...base, detail: true, rsvps: [rsvp("dev@innovinlabs.com", true, "a", "2026-12-11T00:00:00.000Z"), rsvp("dev@innovinlabs.com", false, "b", "2026-12-12T00:00:00.000Z")] });
    expect(v.going).toBe(0);
    expect(v.people?.notGoing).toEqual([{ name: "Dev", pic: expect.objectContaining({ kind: "initials" }) }]);
  });

  it("sends people lists only for a single event, and manage only to admins before it starts", () => {
    const [list] = eventViews({ ...base, rsvps: [] });
    expect(list.people).toBeUndefined();
    expect(list.answer).toBeNull();
    expect(list.canManage).toBe(false);
    expect(eventViews({ ...base, admin: true, rsvps: [] })[0].canManage).toBe(true);
    expect(eventViews({ ...base, admin: true, now: Date.parse("2026-12-19T00:00:00Z"), rsvps: [] })[0].canManage).toBe(false);
  });
});
