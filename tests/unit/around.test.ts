import { describe, expect, it } from "vitest";
import { directory, groupAround, shortNames, yearsSince } from "@/lib/around";
import type { AttendanceRow, AwayRow, EmployeeRow } from "@/lib/types";
import type { ZohoLeaveRecord } from "@/lib/zoho-people";

const TODAY = "2026-12-04";
const emp = (email: string, name: string, extra: Partial<EmployeeRow> = {}): EmployeeRow => ({ email, name, picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: "", lastSeenAt: "", ...extra });
const att = (email: string, declaredMode: "office" | "remote", date = TODAY): AttendanceRow => ({ id: email + date, email, date, checkInAt: `${date}T04:00:00.000Z`, checkOutAt: null, lat: null, lng: null, accuracyM: null, declaredMode });
const away = (email: string, status: AwayRow["status"], startDate = TODAY, endDate = TODAY): AwayRow => ({ id: email + status, email, type: "leave", leaveType: "cl", halfDay: false, days: 1, startDate, endDate, reason: "private", status, submitterRef: "ref", decidedBy: null, decidedAt: null, createdAt: "" } as AwayRow);
const zoho = (dates: string[]): ZohoLeaveRecord[] => [{ id: "z", from: dates[0], to: dates[dates.length - 1], type: "Sick Leave", days: dates.length, dates, status: "approved" }];

describe("groupAround", () => {
  const employees = [
    emp("me@x", "Amit Jaison"), emp("asha@x", "Asha Nair"), emp("ravi@x", "Ravi Kumar"), emp("neha@x", "Neha S"),
    emp("old@x", "Old Timer", { leftOn: "2026-01-01" }), emp("pend@x", "Pending Person"), emp("zoe@x", "Zoe Ross"), emp("none@x", "Not Marked"),
  ];
  const result = groupAround({
    viewer: "ME@x",
    today: TODAY,
    employees,
    attendance: [att("me@x", "remote"), att("asha@x", "office"), att("ravi@x", "remote"), att("old@x", "remote"), att("neha@x", "remote", "2026-12-03")],
    away: [away("neha@x", "approved", "2026-12-01", "2026-12-05"), away("pend@x", "pending"), away("ravi@x", "approved")],
    zoho: new Map([["zoe@x", zoho([TODAY])]]),
  });

  it("lists remote and approved leave by first name, never you or anyone who has left", () => {
    expect(result).toEqual({ remote: [{ name: "Ravi", pic: expect.objectContaining({ kind: "initials" }) }], leave: [{ name: "Neha", pic: expect.objectContaining({ kind: "initials" }) }, { name: "Zoe", pic: expect.objectContaining({ kind: "initials" }) }] });
  });
  it("keeps office people out (Home's In office list has them) and a mark beats leave", () => {
    expect(result.remote.map((p) => p.name)).not.toContain("Asha");
    expect(result.leave.map((p) => p.name)).not.toContain("Ravi");
  });
  it("never shows a pending request, a leave type, a reason or anyone not marked", () => {
    const text = JSON.stringify(result);
    expect(text).not.toMatch(/Pending|Sick|private|Not|Old|Amit/);
  });
});

describe("shortNames", () => {
  it("adds a last initial only when first names collide", () => {
    expect(shortNames(["Arun Das", "Arun Menon", "Priya"])).toEqual(["Arun D.", "Arun M.", "Priya"]);
    expect(shortNames(["Arun", "Arun"])).toEqual(["Arun", "Arun"]);
  });
});

describe("directory", () => {
  const people = directory({
    viewer: "me@x",
    today: TODAY,
    employees: [emp("zed@x", "Zed Q", { officeDays: [2, 0] }), emp("me@x", "Amit J"), emp("gone@x", "Gone G", { leftOn: "2026-01-01" }), emp("pend@x", "Pend P"), emp("rem@x", "Remy R", { officeExempt: true, officeDays: [1] })],
    attendance: [att("zed@x", "office"), att("rem@x", "remote")],
    away: [away("pend@x", "pending")],
    zoho: new Map(),
    people: new Map([["zed@x", { team: "QA", birthday: null }]]),
  });
  it("lists everyone still here, sorted, with team, today and usual days; you are marked", () => {
    expect(people.map((p) => [p.name, p.team, p.today, p.officeDays, p.me])).toEqual([
      ["Amit J", null, null, [], true],
      ["Pend P", null, null, [], false],
      ["Remy R", null, "remote", [], false],
      ["Zed Q", "QA", "office", [0, 2], false],
    ]);
  });
  it("carries no leave type, reason or time", () => {
    expect(JSON.stringify(people)).not.toMatch(/private|cl"|checkIn|T04/);
  });

  const profile = (viewerOffice: boolean, viewerSayHi: boolean) => directory({
    viewer: "me@x",
    today: TODAY,
    employees: [
      emp("me@x", "Amit J", { sayHi: viewerSayHi }),
      emp("zo@x", "Zoe Z", { birthday: "01-01", joinedOn: "2023-06-03", sayHi: true }),
      emp("hid@x", "Hid H", { birthday: "05-05", hideBirthday: true, joinedOn: TODAY, sayHi: false }),
      emp("non@x", "Non N"),
    ],
    attendance: viewerOffice ? [att("me@x", "office")] : [],
    away: [],
    zoho: new Map(),
    people: new Map([["zo@x", { team: null, birthday: "03-14" }]]),
  });
  it("birthday: Zoho first, then the admin-entered one; hidden is never sent", () => {
    const p = profile(true, true);
    const by = (e: string) => p.find((x) => x.email === e)!;
    expect([by("zo@x").birthday, by("zo@x").birthdayHidden]).toEqual(["03-14", false]);
    expect([by("hid@x").birthday, by("hid@x").birthdayHidden]).toEqual([null, true]);
    expect(by("non@x").birthday).toBeNull();
    expect(JSON.stringify(p)).not.toContain("05-05");
  });
  it("years at Innovin are whole years, never the date", () => {
    const p = profile(true, true);
    expect(p.find((x) => x.email === "zo@x")!.years).toBe(yearsSince("2023-06-03", TODAY));
    expect(p.find((x) => x.email === "hid@x")!.years).toBe(0);
    expect(p.find((x) => x.email === "non@x")!.years).toBeNull();
    expect(JSON.stringify(p)).not.toContain("2023-06-03");
  });
  it("Say hi flags go only to a viewer who can say hi (opted in and in the office)", () => {
    expect(profile(true, true).filter((x) => !x.me).map((x) => x.sayHi)).toEqual([false, false, true]);
    expect(profile(false, true).some((x) => "sayHi" in x)).toBe(false);
    expect(profile(true, false).some((x) => "sayHi" in x)).toBe(false);
  });
});

describe("yearsSince", () => {
  it("counts whole years and handles the day before an anniversary", () => {
    expect(yearsSince("2024-06-03", "2026-06-02")).toBe(1);
    expect(yearsSince("2024-06-03", "2026-06-03")).toBe(2);
    expect(yearsSince("2026-12-01", "2026-12-28")).toBe(0);
    expect(yearsSince(null, "2026-12-28")).toBeNull();
    expect(yearsSince("2027-01-01", "2026-12-28")).toBeNull();
  });
});
