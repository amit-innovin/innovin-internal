import { afterEach, beforeEach, expect, it, vi } from "vitest";
const employee = "12345678901234567890";
beforeEach(() => vi.resetModules());
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function configure() {
  vi.stubEnv("ZOHO_CLIENT_ID", "test-client"); vi.stubEnv("ZOHO_CLIENT_SECRET", "test-secret"); vi.stubEnv("ZOHO_REFRESH_TOKEN", "test-refresh");
  vi.stubEnv("ZOHO_DATA_CENTER", "in"); vi.stubEnv("ZOHO_DATE_FORMAT", "yyyy-MM-dd");
  vi.stubEnv("ZOHO_EMPLOYEE_IDS", JSON.stringify({ "a@innovinlabs.com": employee }));
  vi.stubEnv("ZOHO_LEAVE_TYPE_IDS", JSON.stringify({ cl: "1", sl: "2", el: "3", fl: "4" }));
}
function provider(wrongEmployee = false) {
  return vi.fn(async (input: string | URL) => {
    const url = new URL(input.toString());
    if (url.hostname.startsWith("accounts.")) return Response.json({ access_token: "fixture-token", expires_in: 3600 });
    expect(url.hostname).toBe("people.zoho.in");
    expect(JSON.parse(url.searchParams.get("employee")!)).toEqual([employee]);
    if (url.pathname.includes("bookedAndBalance")) return Response.json({ report: { [employee]: { "1": { balance: 3, booked: 1 }, "2": { balance: "", booked: 0 }, "3": { balance: 12, booked: 0 }, "4": { balance: 1, booked: 0 } } } });
    return Response.json({ records: { "r1": { "Employee.ID": wrongEmployee ? "9999" : employee, ApprovalStatus: "Approved", Unit: "Days", From: "2026-11-02", To: "2026-11-02", Leavetype: "Casual", Days: { "2026-11-02": { LeaveCount: 1 } }, Reason: "Private reason must not be returned" } } });
  });
}
it("preserves unsafe numeric provider IDs without rounding", async () => {
  const { parseZohoJSON } = await import("@/lib/zoho-people");
  expect(parseZohoJSON('{"Employee.ID":12345678901234567890}')).toEqual({ "Employee.ID": employee });
});
it("shows an honest disconnected state without making a provider request", async () => {
  vi.stubEnv("ZOHO_CLIENT_ID", "");
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const { zohoLeave } = await import("@/lib/zoho-people");
  expect((await zohoLeave("a@innovinlabs.com", 2026)).state).toBe("not-connected");
  expect(fetcher).not.toHaveBeenCalled();
});
it("reads only the mapped employee and keeps missing balances distinct from zero", async () => {
  configure(); const fetcher = provider(); vi.stubGlobal("fetch", fetcher);
  const { zohoLeave } = await import("@/lib/zoho-people");
  const result = await zohoLeave("a@innovinlabs.com", 2026);
  expect(result.state).toBe("ready");
  expect(result.data?.balances.find(b => b.type === "sl")?.remaining).toBeNull();
  expect(result.data?.approved).toMatchObject([{ dates: ["2026-11-02"] }]);
  expect(JSON.stringify(result)).not.toContain("Private reason");
  expect((await zohoLeave("b@innovinlabs.com", 2026)).state).toBe("unmapped");
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it("fails closed when the provider returns another employee", async () => {
  configure(); vi.stubGlobal("fetch", provider(true));
  const { zohoLeave } = await import("@/lib/zoho-people");
  const result = await zohoLeave("a@innovinlabs.com", 2026);
  expect(result.state).toBe("unavailable");
  expect(result.data).toBeUndefined();
});

it("groups team approval dates by mapped employee and ignores zero-day entries", async () => {
  configure();
  vi.stubEnv("ZOHO_EMPLOYEE_IDS", JSON.stringify({ "a@innovinlabs.com": employee, "b@innovinlabs.com": "42" }));
  const fetcher = vi.fn(async (input: string | URL) => {
    const url = new URL(input.toString());
    if (url.hostname.startsWith("accounts.")) return Response.json({ access_token: "fixture-token", expires_in: 3600 });
    expect(JSON.parse(url.searchParams.get("employee")!)).toEqual([employee, "42"]);
    expect(url.pathname).toContain("leaves/records");
    return Response.json({ records: { r1: {
      "Employee.ID": "42", ApprovalStatus: "Approved", Unit: "Days", From: "2026-11-02", To: "2026-11-03",
      Leavetype: "Casual", Days: { "2026-11-02": { LeaveCount: 0 }, "2026-11-03": { LeaveCount: 0.5 } },
    } } });
  });
  vi.stubGlobal("fetch", fetcher);
  const { zohoTeamLeave, approvedZohoLeaveOn } = await import("@/lib/zoho-people");
  const records = await zohoTeamLeave(["b@innovinlabs.com", "a@innovinlabs.com", "unmapped@innovinlabs.com"], 2026);
  expect(records.get("a@innovinlabs.com")).toEqual([]);
  expect(records.has("unmapped@innovinlabs.com")).toBe(false);
  expect(approvedZohoLeaveOn(records.get("b@innovinlabs.com"), "2026-11-02")).toBeUndefined();
  expect(approvedZohoLeaveOn(records.get("b@innovinlabs.com"), "2026-11-03")?.days).toBe(0.5);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("auto-discovers employees, joining dates, all leave types, and pending/approved requests by email", async () => {
  vi.stubEnv("ZOHO_CLIENT_ID", "test-client");
  vi.stubEnv("ZOHO_CLIENT_SECRET", "test-secret");
  vi.stubEnv("ZOHO_REFRESH_TOKEN", "test-refresh");
  vi.stubEnv("ZOHO_DATA_CENTER", "in");
  vi.stubEnv("ZOHO_DATE_FORMAT", "dd-MMM-yyyy");
  vi.stubEnv("ZOHO_EMPLOYEE_IDS", "{}");
  vi.stubEnv("ZOHO_LEAVE_TYPE_IDS", "{}");

  const bigId = "261830000001234567";
  const fetcher = vi.fn(async (input: string | URL) => {
    const url = new URL(input.toString());
    if (url.hostname.startsWith("accounts.")) return Response.json({ access_token: "auto-tok", expires_in: 3600 });
    if (url.pathname.endsWith("/forms/employee/getRecords")) {
      return Response.json({
        response: {
          status: 0,
          result: [
            {
              [bigId]: [
                {
                  Zoho_ID: bigId,
                  EmailID: "Amit.Jaison@InnovinLabs.com",
                  FirstName: "Amit",
                  LastName: "Jaison",
                  EmployeeID: "INV-01",
                  Department: "Engineering",
                  Designation: "Founder",
                  Dateofjoining: "01-Sep-2025",
                  Date_of_birth: "14-Mar-1990",
                  Employeestatus: "Active",
                },
              ],
            },
            // Duplicate email collision must be skipped fail-closed.
            { "901": [{ EmailID: "dup@innovinlabs.com", Dateofjoining: "01-Jan-2025" }] },
            { "902": [{ EmailID: "dup@innovinlabs.com", Dateofjoining: "02-Jan-2025" }] },
          ],
        },
      });
    }
    if (url.pathname.includes("bookedAndBalance")) {
      expect(url.searchParams.get("leavetype")).toBeNull();
      return Response.json({
        report: {
          [bigId]: {
            "11": { balance: 3.5, booked: 0.5 },
            "12": { balance: 6, booked: 0 },
            "13": { balance: 12, booked: 3 },
            "14": { balance: 2, booked: 0 },
            "15": { balance: 4, booked: 1 },
          },
        },
        leavetypes: {
          "11": { name: "Casual Leave", code: "CL", unit: "Days" },
          "12": { name: "Sick Leave", code: "SL", unit: "Days" },
          "13": { name: "Privilege Leave", code: "EL", unit: "Days" },
          "14": { name: "Flexible Leave", code: "FL", unit: "Days" },
          "15": { unit: "Days" }, // Missing name -> should resolve via getLeaveTypeDetails
        },
      });
    }
    if (url.pathname.includes("getLeaveTypeDetails")) {
      return Response.json({
        response: {
          status: 0,
          result: [{ Id: "15", Name: "Comp Off", Code: "CO", Unit: "Days" }],
        },
      });
    }
    if (url.pathname.includes("leaves/records")) {
      return Response.json({
        records: {
          rApproved: {
            "Employee.ID": bigId,
            ApprovalStatus: "Approved",
            Unit: "Days",
            From: "10-Nov-2026",
            To: "10-Nov-2026",
            Leavetype: "Casual Leave",
            "Leavetype.ID": "11",
            Days: { "10-Nov-2026": { LeaveCount: 0.5 } },
            Reason: "Private reason should never appear",
          },
          rPending: {
            "Employee.ID": bigId,
            ApprovalStatus: "Pending",
            Unit: "Days",
            From: "24-Dec-2026",
            To: "24-Dec-2026",
            Leavetype: "Comp Off",
            "Leavetype.ID": "15",
            Days: { "24-Dec-2026": { LeaveCount: 1 } },
            Reason: "Also private",
          },
        },
      });
    }
    return new Response("Not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);

  const { zohoDirectory, zohoLeave, zohoTeamSummary } = await import("@/lib/zoho-people");
  const dir = await zohoDirectory();
  expect(JSON.stringify(dir.employees.get("amit.jaison@innovinlabs.com"))).not.toContain("1990");
  expect(dir.state).toBe("ready");
  expect(dir.employees.get("amit.jaison@innovinlabs.com")).toMatchObject({
    erecno: bigId,
    joinedOn: "2025-09-01",
    employeeCode: "INV-01",
    department: "Engineering",
    birthday: "03-14",
    designation: "Founder",
  });
  expect(dir.employees.has("dup@innovinlabs.com")).toBe(false);

  const leave = await zohoLeave("amit.jaison@innovinlabs.com", 2026);
  expect(leave.state).toBe("ready");
  expect(leave.data?.employee?.joinedOn).toBe("2025-09-01");
  expect(leave.data?.balances).toEqual([
    { type: "cl", remaining: 3.5, booked: 0.5 },
    { type: "sl", remaining: 6, booked: 0 },
    { type: "el", remaining: 12, booked: 3 },
    { type: "fl", remaining: 2, booked: 0 },
  ]);
  expect(leave.data?.extraBalances).toEqual([
    { id: "15", key: "co", code: "CO", name: "Comp Off", unit: "Days", remaining: 4, booked: 1, opening: null },
  ]);
  expect(leave.data?.approved).toMatchObject([{ id: "rApproved", days: 0.5, dates: ["2026-11-10"] }]);
  expect(leave.data?.pending).toMatchObject([{ id: "rPending", type: "Comp Off", days: 1, dates: ["2026-12-24"] }]);
  expect(JSON.stringify(leave)).not.toContain("Private reason");
  expect((await zohoLeave("nobody@innovinlabs.com", 2026)).state).toBe("unmapped");

  const team = await zohoTeamSummary(["amit.jaison@innovinlabs.com", "nobody@innovinlabs.com"], 2026);
  expect(team.get("amit.jaison@innovinlabs.com")?.pending).toHaveLength(1);
  expect(team.get("amit.jaison@innovinlabs.com")?.extraBalances[0]?.name).toBe("Comp Off");
  expect(team.has("nobody@innovinlabs.com")).toBe(false);
});

it("discovers Zoho holidays (v3 + v2 fallback), keeps restricted separate, and reads attendance gracefully", async () => {
  vi.stubEnv("ZOHO_CLIENT_ID", "test-client");
  vi.stubEnv("ZOHO_CLIENT_SECRET", "test-secret");
  vi.stubEnv("ZOHO_REFRESH_TOKEN", "test-refresh");
  vi.stubEnv("ZOHO_DATA_CENTER", "in");
  vi.stubEnv("ZOHO_DATE_FORMAT", "dd-MMM-yyyy");

  let callMode: "v3" | "v2" = "v3";
  const fetcher = vi.fn(async (input: string | URL) => {
    const url = new URL(input.toString());
    if (url.hostname.startsWith("accounts.")) return Response.json({ access_token: "hol-tok", expires_in: 3600 });
    if (url.pathname.includes("/v3/leave-tracker/holidays")) {
      if (callMode === "v2") return new Response("Not Found", { status: 404 });
      return Response.json({
        data: [
          {
            holiday_name: "Onam",
            is_restricted_holiday: false,
            days: { "2027-09-14": { holiday_count: 1 }, "2027-09-15": { holiday_count: 1 } },
          },
          {
            holiday_name: "Varalakshmi Vratam",
            is_restricted_holiday: true,
            from_date: "20-Aug-2027",
            to_date: "20-Aug-2027",
          },
        ],
      });
    }
    if (url.pathname.includes("/leave/v2/holidays/get")) {
      return Response.json({
        data: [
          { Date: "26-Jan-2028", Name: "Republic Day", isRestrictedHoliday: false },
          { Date: "17-Mar-2028", Name: "Optional Day", isRestrictedHoliday: true },
        ],
      });
    }
    if (url.pathname.includes("/attendance/getUserReport")) {
      return Response.json({
        "03-Dec-2026": { FirstIn: "09:42", LastOut: "18:10", TotalHours: "08:28", Status: "Present" },
      });
    }
    return new Response("Denied", { status: 403 });
  });
  vi.stubGlobal("fetch", fetcher);

  const { zohoHolidays, zohoAttendance } = await import("@/lib/zoho-people");
  const { holidaysFor, isWorkingDay, nonWorkingReason, leaveCost } = await import("@/lib/leave");

  const hol2027 = await zohoHolidays(2027);
  expect(hol2027.state).toBe("ready");
  expect(hol2027.holidays).toEqual({ "2027-09-14": "Onam", "2027-09-15": "Onam" });
  expect(hol2027.restricted).toEqual({ "2027-08-20": "Varalakshmi Vratam" });
  // Without Zoho only the fixed dates count; Zoho's list replaces them.
  expect(holidaysFor(2027)["2027-01-26"]).toBe("Republic Day");
  expect(isWorkingDay("2027-01-26")).toBe(false);
  expect(holidaysFor(2027, hol2027.holidays)).toEqual({ "2027-09-14": "Onam", "2027-09-15": "Onam" });
  expect(isWorkingDay("2027-09-14", undefined, hol2027.holidays)).toBe(false);
  expect(nonWorkingReason("2027-09-15", undefined, hol2027.holidays)).toBe("Onam");
  // Restricted/optional holiday remains a normal working day unless closed/booked via FL.
  expect(isWorkingDay("2027-08-20", undefined, hol2027.holidays)).toBe(true);
  expect(leaveCost("2027-09-14", "2027-09-16", false, undefined, hol2027.holidays)).toBe(1);

  callMode = "v2";
  const hol2028 = await zohoHolidays(2028);
  expect(hol2028.holidays).toEqual({ "2028-01-26": "Republic Day" });
  expect(hol2028.restricted).toEqual({ "2028-03-17": "Optional Day" });

  const att = await zohoAttendance("amit.jaison@innovinlabs.com", "2026-12-01", "2026-12-03");
  expect(att.state).toBe("ready");
  expect(att.entries).toEqual([
    { date: "2026-12-03", status: "Present", checkIn: "09:42", checkOut: "18:10", totalHours: "08:28" },
  ]);
});

it("birthdayFromZoho keeps day and month only, in every supported format", async () => {
  const { birthdayFromZoho } = await import("@/lib/zoho-people");
  expect(birthdayFromZoho("14-Mar-1990", "dd-MMM-yyyy")).toBe("03-14");
  expect(birthdayFromZoho("1990-03-14", "yyyy-MM-dd")).toBe("03-14");
  expect(birthdayFromZoho("14-03-1990", "dd-MM-yyyy")).toBe("03-14");
  for (const v of [undefined, null, "", "-", "31-Feb-1990"]) expect(birthdayFromZoho(v, "dd-MMM-yyyy")).toBeNull();
});
