import crypto from "node:crypto";
import { hit } from "./rate-limit";
import { todayIST } from "./time";

const TYPES = ["cl", "sl", "el", "fl"] as const;
export type BalanceType = typeof TYPES[number];

export type ZohoLeaveTypeInfo = {
  id: string;
  key: BalanceType | string;
  code: string | null;
  name: string;
  unit: string;
};

export type ZohoBalanceRow = { type: BalanceType; remaining: number | null; booked: number | null };

export type ZohoDiscoveredBalance = {
  id: string;
  key: BalanceType | string;
  code: string | null;
  name: string;
  unit: string;
  remaining: number | null;
  booked: number | null;
  opening: number | null;
};

export type ZohoLeaveRecord = {
  id: string;
  from: string;
  to: string;
  type: string;
  typeId?: string;
  days: number;
  dates: string[];
  status?: "approved" | "pending";
};

export type ZohoEmployeeProfile = {
  erecno: string;
  email: string;
  name: string;
  employeeCode: string | null;
  department: string | null;
  designation: string | null;
  joinedOn: string | null;
  exitDate: string | null;
  // Day and month only ("MM-DD"). The year is dropped as soon as it is read.
  birthday: string | null;
  status: string | null;
};

export type ZohoAttendanceEntry = {
  date: string;
  status: string | null;
  checkIn: string | null;
  checkOut: string | null;
  totalHours: string | null;
};

export type ZohoLeaveData = {
  fetchedAt: string;
  balances: ZohoBalanceRow[];
  extraBalances?: ZohoDiscoveredBalance[];
  leaveTypes?: ZohoLeaveTypeInfo[];
  approved: ZohoLeaveRecord[];
  pending?: ZohoLeaveRecord[];
  employee?: ZohoEmployeeProfile;
};

export type ZohoLeaveResult = {
  state: "not-connected" | "unmapped" | "ready" | "stale" | "unavailable";
  message: string;
  data?: ZohoLeaveData;
};

export type ZohoDirectoryResult = {
  state: "not-connected" | "ready" | "stale" | "unavailable";
  employees: Map<string, ZohoEmployeeProfile>;
  fetchedAt?: string;
  message?: string;
};

export type ZohoHolidaysResult = {
  state: "not-connected" | "ready" | "stale" | "unavailable";
  holidays: Record<string, string>;
  restricted: Record<string, string>;
  fetchedAt?: string;
};

export type ZohoAttendanceResult = {
  state: "not-connected" | "unmapped" | "ready" | "stale" | "unavailable";
  entries: ZohoAttendanceEntry[];
  fetchedAt?: string;
};

type BaseConfig = {
  domain: string;
  client: string;
  secret: string;
  refresh: string;
  dateFormat: string;
  portalId: string;
  explicitEmployees: Record<string, string> | null;
  explicitTypes: Record<BalanceType, string> | null;
  fingerprint: string;
};

const cache = new Map<string, { data?: ZohoLeaveData; checked: number; pending?: Promise<ZohoLeaveResult>; result?: ZohoLeaveResult }>();
const directoryCache = new Map<string, { data?: Map<string, ZohoEmployeeProfile>; fetchedAt?: string; checked: number; pending?: Promise<ZohoDirectoryResult>; result?: ZohoDirectoryResult }>();
const holidaysCache = new Map<string, { holidays?: Record<string, string>; restricted?: Record<string, string>; fetchedAt?: string; checked: number; pending?: Promise<ZohoHolidaysResult>; result?: ZohoHolidaysResult }>();
const leaveTypeCache = new Map<string, { checked: number; map: Map<string, { name?: string; code?: string; unit?: string }> }>();
const attendanceCache = new Map<string, { entries?: ZohoAttendanceEntry[]; fetchedAt?: string; checked: number; pending?: Promise<ZohoAttendanceResult>; result?: ZohoAttendanceResult }>();

let tokenCache: { fingerprint: string; value: string; expires: number } | undefined;
let tokenPending: { fingerprint: string; promise: Promise<string> } | undefined;
let tokenFailure: { fingerprint: string; retryAt: number } | undefined;
const TTL = 5 * 60_000;
const MAX_STALE = 24 * 60 * 60_000;
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const identifier = (value: unknown) => typeof value === "string" && /^\d+$/.test(value) ? value : typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : "";
const textOf = (value: unknown): string | null => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed && trimmed !== "-" ? trimmed : null;
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    return textOf(o.value ?? o.name ?? o.label ?? o.displayValue);
  }
  return null;
};

// Node 22 preserves the original numeric token through the JSON reviver context.
// Zoho IDs exceed Number.MAX_SAFE_INTEGER; rounding them can cross employee identities.
export function parseZohoJSON(raw: string): unknown {
  const parse = JSON.parse as (text: string, revive: (key: string, value: unknown, context?: { source?: string }) => unknown) => unknown;
  return parse(raw, (_key, value, context) => {
    if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)) {
      if (!context?.source || !/^\d+$/.test(context.source)) throw new Error("Unsupported Zoho numeric value");
      return context.source;
    }
    return value;
  });
}

function pruneCache<T extends { pending?: unknown }>(map: Map<string, T>, max: number, keep: string) {
  if (map.size <= max) return;
  for (const [other, value] of map) {
    if (!value.pending && other !== keep) {
      map.delete(other);
      break;
    }
  }
}

function parseExplicitEmployees(raw: string | undefined): Record<string, string> | null {
  const parsed = object(parseZohoJSON(raw || "{}"));
  const keys = Object.keys(parsed);
  if (keys.length === 0) return null;
  const ids = Object.values(parsed).map(identifier);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length || keys.some((key) => key !== key.trim().toLowerCase())) {
    throw new Error("Invalid Zoho employee mapping");
  }
  return Object.fromEntries(keys.map((email) => [email, identifier(parsed[email])]));
}

function parseExplicitTypes(raw: string | undefined): Record<BalanceType, string> | null {
  const parsed = object(parseZohoJSON(raw || "{}"));
  if (Object.keys(parsed).length === 0) return null;
  const types = Object.fromEntries(TYPES.map((type) => [type, identifier(parsed[type])])) as Record<BalanceType, string>;
  if (TYPES.some((type) => !types[type]) || new Set(Object.values(types)).size !== TYPES.length) {
    throw new Error("Missing Zoho identity mapping");
  }
  return types;
}

function baseConfiguration(): BaseConfig | null {
  const client = process.env.ZOHO_CLIENT_ID;
  const secret = process.env.ZOHO_CLIENT_SECRET;
  const refresh = process.env.ZOHO_REFRESH_TOKEN;
  if (!client || !secret || !refresh) return null;
  const domain = process.env.ZOHO_DATA_CENTER || "com";
  if (!["com", "in", "eu", "com.au", "com.cn"].includes(domain)) throw new Error("Invalid Zoho data center");
  const dateFormat = process.env.ZOHO_DATE_FORMAT || "dd-MMM-yyyy";
  if (!["dd-MMM-yyyy", "yyyy-MM-dd", "dd-MM-yyyy", "MM/dd/yyyy"].includes(dateFormat)) throw new Error("Invalid Zoho date format");
  const portalId = process.env.ZOHO_PEOPLE_PORTAL_ID || "";
  const explicitEmployees = parseExplicitEmployees(process.env.ZOHO_EMPLOYEE_IDS);
  const explicitTypes = parseExplicitTypes(process.env.ZOHO_LEAVE_TYPE_IDS);
  const fingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify([domain, client, secret, refresh, process.env.ZOHO_EMPLOYEE_IDS, process.env.ZOHO_LEAVE_TYPE_IDS, dateFormat, portalId]))
    .digest("hex");
  return { domain, client, secret, refresh, dateFormat, portalId, explicitEmployees, explicitTypes, fingerprint };
}

async function jsonResponse(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error("Zoho request unavailable");
  const text = await response.text();
  if (text.length > 4_000_000) throw new Error("Zoho response too large");
  const parsed = parseZohoJSON(text);
  if (Array.isArray(parsed)) return { items: parsed };
  const body = object(parsed);
  if (body.error || body.errors || object(body.response).errors || body.status === "error") throw new Error("Zoho response rejected");
  return body;
}

async function accessToken(config: BaseConfig): Promise<string> {
  if (tokenCache?.fingerprint === config.fingerprint && tokenCache.expires > Date.now()) return tokenCache.value;
  if (tokenPending?.fingerprint === config.fingerprint) return tokenPending.promise;
  if (tokenFailure?.fingerprint === config.fingerprint && tokenFailure.retryAt > Date.now()) throw new Error("Zoho authorization retry delayed");
  const promise = (async () => {
    if (!hit(`zoho-token:${config.fingerprint}`, 10, 60_000).ok) throw new Error("Zoho token request budget reached");
    const body = await jsonResponse(
      await fetch(`https://accounts.zoho.${config.domain}/oauth/v2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: config.client, client_secret: config.secret, refresh_token: config.refresh }),
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
        redirect: "error",
      }),
    );
    if (typeof body.access_token !== "string" || !body.access_token) throw new Error("Zoho connection needs authorization");
    const expires = Number(body.expires_in);
    if (!Number.isFinite(expires) || expires <= 30) throw new Error("Invalid Zoho token expiry");
    tokenCache = { fingerprint: config.fingerprint, value: body.access_token, expires: Date.now() + (Math.min(expires, 3600) - 30) * 1000 };
    tokenFailure = undefined;
    return body.access_token;
  })();
  tokenPending = { fingerprint: config.fingerprint, promise };
  try {
    return await promise;
  } catch (error) {
    tokenFailure = { fingerprint: config.fingerprint, retryAt: Date.now() + 60_000 };
    throw error;
  } finally {
    if (tokenPending?.promise === promise) tokenPending = undefined;
  }
}

async function read(config: BaseConfig, path: string, params: Record<string, string>, token: string) {
  if (!hit(`zoho-read:${config.fingerprint}`, 40, 60_000).ok) throw new Error("Zoho request budget reached");
  const url = new URL(path, `https://people.zoho.${config.domain}`);
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, {
    headers: { Authorization: `Zoho-oauthtoken ${token}` },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
    redirect: "error",
  });
  if (response.status === 401 && tokenCache?.fingerprint === config.fingerprint) tokenCache = undefined;
  return jsonResponse(response);
}

const numeric = (value: unknown): number | null => {
  if (value === undefined || value === null || value === "") return null;
  const number = typeof value === "number" ? value : typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
  if (!Number.isFinite(number) || Math.abs(number) > 3660) throw new Error("Invalid Zoho leave amount");
  return number;
};

const MONTHS_ABBR = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTHS_TITLE = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function normalizeDate(value: unknown, format: string): string | null {
  if (typeof value !== "string") return null;
  const head = value.trim().split(/[T ]+/)[0];
  if (!head || head === "-") return null;
  const mmm = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(head);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(head);
  const digits = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(head);
  let normalized = "";
  if (iso) {
    normalized = head;
  } else if (mmm) {
    const mon = MONTHS_ABBR.indexOf(mmm[2].toLowerCase());
    if (mon < 0) return null;
    normalized = `${mmm[3]}-${String(mon + 1).padStart(2, "0")}-${mmm[1].padStart(2, "0")}`;
  } else if (digits) {
    const isMDY = format === "MM/dd/yyyy" || (head.includes("/") && format !== "dd-MM-yyyy");
    const month = (isMDY ? digits[1] : digits[2]).padStart(2, "0");
    const day = (isMDY ? digits[2] : digits[1]).padStart(2, "0");
    normalized = `${digits[3]}-${month}-${day}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || !Number.isFinite(Date.parse(normalized)) || new Date(normalized).toISOString().slice(0, 10) !== normalized) {
    return null;
  }
  return normalized;
}

/** A Zoho date of birth as "MM-DD": the birth year never leaves this function. */
export function birthdayFromZoho(value: unknown, format: string): string | null {
  return normalizeDate(value, format)?.slice(5) ?? null;
}

function date(value: unknown, format: string) {
  const normalized = normalizeDate(value, format);
  if (!normalized) throw new Error("Invalid Zoho date");
  return normalized;
}

function dateForRequest(iso: string, format: string) {
  const [year, month, day] = iso.split("-");
  if (format === "dd-MMM-yyyy") return `${day}-${MONTHS_TITLE[Number(month) - 1]}-${year}`;
  if (format === "dd-MM-yyyy") return `${day}-${month}-${year}`;
  if (format === "MM/dd/yyyy") return `${month}/${day}/${year}`;
  return iso;
}

function yearParams(config: BaseConfig, year: number, employees: string[]) {
  return {
    from: dateForRequest(`${year}-01-01`, config.dateFormat),
    to: dateForRequest(`${year}-12-31`, config.dateFormat),
    dateFormat: config.dateFormat,
    employee: JSON.stringify(employees),
  };
}

function portalParam(config: BaseConfig): Record<string, string> {
  return config.portalId ? { portalID: config.portalId } : {};
}

function parseEmployeeRecord(erecno: string, rec: Record<string, unknown>, format: string): { profile: ZohoEmployeeProfile; emails: string[] } | null {
  const id = identifier(erecno) || identifier(rec.erecno) || identifier(rec.Zoho_ID);
  if (!id) return null;
  const primary = [rec.EmailID, rec.Email_ID, rec.Work_email, rec.Work_Email, rec.Email, rec.Office_Email, rec.Official_Email]
    .map(textOf)
    .filter((v): v is string => !!v && v.includes("@"))
    .map((v) => v.toLowerCase());
  const secondary = [rec.Other_Email, rec.Secondary_Email]
    .map(textOf)
    .filter((v): v is string => !!v && v.includes("@"))
    .map((v) => v.toLowerCase());
  const emails = [...new Set([...primary, ...secondary])];
  if (emails.length === 0) return null;
  const first = textOf(rec.FirstName ?? rec.First_Name);
  const last = textOf(rec.LastName ?? rec.Last_Name);
  const full = textOf(rec.FullName ?? rec.Full_Name ?? rec.EmployeeName ?? rec.Name);
  const email = primary[0] ?? emails[0];
  const name = [first, last].filter(Boolean).join(" ").trim() || full || email.split("@")[0];
  const joinedOn = normalizeDate(rec.Dateofjoining ?? rec.Date_of_joining ?? rec.DateOfJoining ?? rec.Joining_Date ?? rec.Joined_On, format);
  const exitDate = normalizeDate(rec.Date_of_exit ?? rec.Dateofexit ?? rec.DateOfExit ?? rec.Exit_Date, format);
  return {
    profile: {
      erecno: id,
      email,
      name,
      employeeCode: textOf(rec.EmployeeID ?? rec.Employee_ID ?? rec.Employee_Code),
      department: textOf(rec.Department),
      designation: textOf(rec.Designation ?? rec.Title),
      joinedOn,
      exitDate,
      birthday: birthdayFromZoho(rec.Date_of_birth ?? rec.DateOfBirth ?? rec.Dateofbirth ?? rec.Birth_Date, format),
      status: textOf(rec.Employeestatus ?? rec.Employee_Status ?? rec.Status),
    },
    emails,
  };
}

async function loadDirectory(config: BaseConfig): Promise<ZohoDirectoryResult> {
  const entry = directoryCache.get(config.fingerprint) ?? { checked: 0 };
  if (entry.result && Date.now() - entry.checked < TTL) return entry.result;
  if (entry.pending) return entry.pending;
  entry.pending = (async (): Promise<ZohoDirectoryResult> => {
    try {
      const token = await accessToken(config);
      const map = new Map<string, ZohoEmployeeProfile>();
      const ambiguous = new Set<string>();
      const register = (erecno: string, rec: Record<string, unknown>) => {
        const parsed = parseEmployeeRecord(erecno, rec, config.dateFormat);
        if (!parsed) return;
        for (const email of parsed.emails) {
          const existing = map.get(email);
          if (existing && existing.erecno !== parsed.profile.erecno) ambiguous.add(email);
          else map.set(email, parsed.profile);
        }
      };
      for (let page = 0; page < 5; page++) {
        const sIndex = page * 200 + 1;
        const body = await read(config, "/people/api/forms/employee/getRecords", { sIndex: String(sIndex), limit: "200" }, token);
        const resp = object(body.response);
        const rows = Array.isArray(resp.result) ? resp.result : Array.isArray(body.result) ? body.result : [];
        for (const item of rows) {
          const obj = object(item);
          const keys = Object.keys(obj);
          // Standard Zoho form response wraps records under { "<erecno>": [ { ... } ] }.
          if (keys.length === 1 && Array.isArray(obj[keys[0]])) {
            for (const inner of obj[keys[0]] as unknown[]) register(keys[0], object(inner));
          } else {
            register(identifier(obj.erecno ?? obj.Zoho_ID), obj);
          }
        }
        if (rows.length < 200) break;
      }
      for (const email of ambiguous) map.delete(email);
      const fetchedAt = new Date().toISOString();
      entry.data = map;
      entry.fetchedAt = fetchedAt;
      return { state: "ready", employees: map, fetchedAt };
    } catch {
      const fresh = entry.data && entry.fetchedAt && Date.now() - Date.parse(entry.fetchedAt) < MAX_STALE;
      return fresh && entry.data
        ? { state: "stale", employees: entry.data, fetchedAt: entry.fetchedAt, message: "Zoho directory could not be refreshed." }
        : { state: "unavailable", employees: new Map(), message: "Zoho directory could not be read (check ZOHOPEOPLE.forms.READ scope)." };
    }
  })();
  directoryCache.set(config.fingerprint, entry);
  pruneCache(directoryCache, 20, config.fingerprint);
  try {
    entry.result = await entry.pending;
    entry.checked = Date.now();
    return entry.result;
  } finally {
    entry.pending = undefined;
  }
}

export type ZohoPerson = { team: string | null; birthday: string | null };

/** Team (Zoho department) and birthday ("MM-DD") by lowercase email. Empty when Zoho isn't
 *  connected or can't be reached, so callers never fail because of Zoho. */
export async function zohoPeople(): Promise<Map<string, ZohoPerson>> {
  try {
    const dir = await zohoDirectory();
    return new Map([...dir.employees].map(([email, p]) => [email, { team: p.department?.trim() || null, birthday: p.birthday }]));
  } catch {
    return new Map();
  }
}

/** Auto-discovers Zoho People employee records indexed by lowercase work email. */
export async function zohoDirectory(): Promise<ZohoDirectoryResult> {
  let config: BaseConfig | null;
  try {
    config = baseConfiguration();
  } catch {
    return { state: "unavailable", employees: new Map(), message: "Invalid Zoho configuration." };
  }
  if (!config) return { state: "not-connected", employees: new Map() };
  return loadDirectory(config);
}

function classifyLeaveKey(id: string, name?: string, code?: string, explicitTypes?: Record<BalanceType, string> | null): BalanceType | string {
  if (explicitTypes) {
    for (const type of TYPES) {
      if (explicitTypes[type] === id) return type;
    }
  }
  const c = (code || "").trim().toLowerCase();
  if (c === "cl") return "cl";
  if (c === "sl") return "sl";
  if (c === "el" || c === "pl") return "el";
  if (c === "fl" || c === "rh") return "fl";
  if (c === "ml") return "ml";
  const n = (name || "").trim().toLowerCase();
  if (/\bcasual\b/.test(n)) return "cl";
  if (/\bsick\b|\bmedical\b/.test(n)) return "sl";
  if (/\bearned\b|\bprivilege\b|\bannual\b/.test(n)) return "el";
  if (/\bflexible\b|\bflexi\b|\brestricted\b|\bfloating\b/.test(n)) return "fl";
  if (/\bmaternity\b/.test(n)) return "ml";
  const slug = (c || n).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || id;
}

async function loadLeaveTypeDetails(config: BaseConfig, employeeId: string, token: string): Promise<Map<string, { name?: string; code?: string; unit?: string }>> {
  const key = `${config.fingerprint}:${employeeId}`;
  const cached = leaveTypeCache.get(key);
  if (cached && Date.now() - cached.checked < TTL) return cached.map;
  const map = new Map<string, { name?: string; code?: string; unit?: string }>();
  try {
    const body = await read(config, "/people/api/leave/getLeaveTypeDetails", { userId: employeeId }, token);
    const resp = object(body.response);
    const rows = Array.isArray(resp.result) ? resp.result : Array.isArray(body.items) ? body.items : Array.isArray(body.result) ? body.result : [];
    for (const raw of rows) {
      const r = object(raw);
      const id = identifier(r.Id ?? r.id ?? r.leavetypeid ?? r.LeaveTypeId ?? r.leaveTypeId);
      if (!id) continue;
      map.set(id, {
        name: textOf(r.Name ?? r.name ?? r.leaveTypeName ?? r.Leavetype) ?? undefined,
        code: textOf(r.Code ?? r.code ?? r.shortName) ?? undefined,
        unit: textOf(r.Unit ?? r.unit) ?? undefined,
      });
    }
  } catch {
    // Optional enrichment: bookedAndBalance / leaves/records still supply type names when getLeaveTypeDetails is unavailable.
  }
  leaveTypeCache.set(key, { checked: Date.now(), map });
  if (leaveTypeCache.size > 100) {
    for (const other of leaveTypeCache.keys()) {
      if (other !== key) {
        leaveTypeCache.delete(other);
        break;
      }
    }
  }
  return map;
}

async function fetchLeaves(config: BaseConfig, year: number, employees: string[], token: string, strictUnits: boolean) {
  const params = yearParams(config, year, employees);
  const approved = new Map<string, ZohoLeaveRecord[]>(employees.map((id) => [id, []]));
  const pending = new Map<string, ZohoLeaveRecord[]>(employees.map((id) => [id, []]));
  const ids = new Set<string>();
  for (let page = 0; page < 5; page++) {
    // Zoho documents this v2 records path without /people; the balance path includes it.
    const body = await read(
      config,
      "/api/v2/leavetracker/leaves/records",
      {
        ...params,
        approvalStatus: JSON.stringify(["APPROVED", "PENDING"]),
        dataSelect: "ALL",
        startIndex: String(page * 200),
        limit: "200",
        ...portalParam(config),
      },
      token,
    );
    if (!body.records || typeof body.records !== "object" || Array.isArray(body.records)) throw new Error("Zoho leave records missing");
    const rows = Object.entries(object(body.records));
    for (const [id, value] of rows) {
      const row = object(value);
      const empId = identifier(row["Employee.ID"]);
      const approvedList = approved.get(empId);
      const pendingList = pending.get(empId);
      if (!approvedList || !pendingList) throw new Error("Zoho employee mismatch");
      const statusRaw = String(row.ApprovalStatus || "").toLowerCase();
      if (statusRaw !== "approved" && statusRaw !== "pending") continue;
      if (!/^days?$/i.test(String(row.Unit))) {
        if (strictUnits) throw new Error("Zoho leave units require mapping");
        continue;
      }
      if (ids.has(id)) throw new Error("Zoho pagination repeated records");
      ids.add(id);
      const amounts = Object.entries(object(row.Days)).map(([value, day]) => ({ date: date(value, config.dateFormat), amount: numeric(object(day).LeaveCount) }));
      if (!amounts.length || amounts.some(({ amount }) => amount === null || amount < 0 || amount > 1)) throw new Error("Zoho leave days missing");
      const from = date(row.From, config.dateFormat);
      const to = date(row.To, config.dateFormat);
      if (from > to || amounts.some(({ date }) => date < from || date > to)) throw new Error("Invalid Zoho leave range");
      const record: ZohoLeaveRecord = {
        id,
        from,
        to,
        type: typeof row.Leavetype === "string" ? row.Leavetype : "Leave",
        typeId: identifier(row["Leavetype.ID"]) || undefined,
        days: amounts.reduce((total, { amount }) => total + (amount ?? 0), 0),
        dates: amounts.filter(({ amount }) => (amount ?? 0) > 0).map(({ date }) => date),
        status: statusRaw,
      };
      if (statusRaw === "approved") approvedList.push(record);
      else pendingList.push(record);
    }
    if (rows.length < 200) {
      for (const list of approved.values()) list.sort((a, b) => a.from.localeCompare(b.from));
      for (const list of pending.values()) list.sort((a, b) => a.from.localeCompare(b.from));
      return { approved, pending };
    }
  }
  throw new Error("Zoho leave pagination incomplete");
}

function buildDiscoveredBalances(
  employeeId: string,
  employeeReport: Record<string, unknown>,
  reportTypes: Record<string, unknown>,
  typeMeta: Map<string, { name?: string; code?: string; unit?: string }>,
  records: ZohoLeaveRecord[],
  explicitTypes: Record<BalanceType, string> | null,
) {
  const typeNamesFromRecords = new Map<string, string>();
  for (const r of records) {
    if (r.typeId && r.type) typeNamesFromRecords.set(r.typeId, r.type);
  }
  const typeIds = new Set<string>([
    ...Object.keys(employeeReport),
    ...Object.entries(reportTypes)
      .filter(([, meta]) => Object.hasOwn(object(object(meta).employees), employeeId))
      .map(([id]) => id),
    ...(explicitTypes ? Object.values(explicitTypes) : []),
  ]);

  const discovered: ZohoDiscoveredBalance[] = [];
  const leaveTypes: ZohoLeaveTypeInfo[] = [];
  const usedCoreKeys = new Set<BalanceType>();

  for (const id of typeIds) {
    const meta = object(reportTypes[id]);
    const extraMeta = typeMeta.get(id);
    const empSub = object(object(meta.employees)[employeeId]);
    const row = Object.keys(object(employeeReport[id])).length ? object(employeeReport[id]) : empSub;
    const unitRaw = textOf(meta.unit) ?? extraMeta?.unit ?? "Days";
    const name = textOf(meta.name ?? meta.leavetypename ?? meta.leaveTypeName) ?? extraMeta?.name ?? typeNamesFromRecords.get(id) ?? `Leave ${id}`;
    const code = textOf(meta.code ?? meta.shortName) ?? extraMeta?.code ?? null;
    let key = classifyLeaveKey(id, name, code ?? undefined, explicitTypes);
    const isCore = (TYPES as readonly string[]).includes(key);
    if (isCore && usedCoreKeys.has(key as BalanceType)) {
      key = `${key}-${id}`;
    } else if (isCore) {
      usedCoreKeys.add(key as BalanceType);
    }

    const isDays = /^days?$/i.test(unitRaw);
    if (explicitTypes && isCore && !isDays) throw new Error("Zoho balance is not in days");

    const remaining = isDays ? numeric(row.balance ?? empSub.balance) : null;
    const booked = isDays ? numeric(row.booked ?? empSub.booked) : null;
    const opening = isDays ? numeric(row.openingBalance ?? empSub.openingBalance) : null;

    leaveTypes.push({ id, key, code, name, unit: unitRaw });
    discovered.push({ id, key, code, name, unit: unitRaw, remaining, booked, opening });
  }

  const byCore = new Map<BalanceType, ZohoBalanceRow>();
  for (const item of discovered) {
    if ((TYPES as readonly string[]).includes(item.key) && /^days?$/i.test(item.unit)) {
      byCore.set(item.key as BalanceType, { type: item.key as BalanceType, remaining: item.remaining, booked: item.booked });
    }
  }
  const balances: ZohoBalanceRow[] = explicitTypes
    ? TYPES.map((type) => byCore.get(type) ?? { type, remaining: null, booked: null })
    : TYPES.flatMap((type) => {
        const found = byCore.get(type);
        return found ? [found] : [];
      });
  const extraBalances = discovered.filter((d) => !(TYPES as readonly string[]).includes(d.key));
  return { balances, extraBalances, leaveTypes, discovered };
}

async function fetchBalanceAndLeaves(config: BaseConfig, employeeIds: string[], year: number, token: string, singleLimit: boolean) {
  const params = yearParams(config, year, employeeIds);
  const balanceQuery: Record<string, string> = {
    ...params,
    to: year === Number(todayIST().slice(0, 4)) ? dateForRequest(todayIST(), config.dateFormat) : params.to,
    unit: "Day",
    startIndex: "0",
    limit: singleLimit && config.explicitTypes ? "1" : "200",
    ...(config.explicitTypes ? { leavetype: JSON.stringify(Object.values(config.explicitTypes)) } : {}),
  };
  const [report, leaves] = await Promise.all([
    read(config, "/people/api/v2/leavetracker/reports/bookedAndBalance", balanceQuery, token),
    fetchLeaves(config, year, employeeIds, token, !!config.explicitTypes),
  ]);
  const reportMap = object(report.report);
  const reportTypes = object(report.leavetypes);
  const hasUnnamed = !config.explicitTypes && employeeIds.some((eid) =>
    Object.keys(object(reportMap[eid])).some((tid) => !textOf(object(reportTypes[tid]).name)),
  );
  const typeMeta = hasUnnamed && employeeIds[0] ? await loadLeaveTypeDetails(config, employeeIds[0], token) : new Map();
  return { reportMap, reportTypes, typeMeta, leaves };
}

async function loadEmployeeData(
  config: BaseConfig,
  employeeId: string,
  year: number,
  profile?: ZohoEmployeeProfile,
): Promise<ZohoLeaveData> {
  const token = await accessToken(config);
  const { reportMap, reportTypes, typeMeta, leaves } = await fetchBalanceAndLeaves(config, [employeeId], year, token, true);
  const employeeReport = object(reportMap[employeeId]);
  const hasPerEmployeeSection = Object.keys(employeeReport).length > 0 || Object.values(reportTypes).some((m) => Object.hasOwn(object(object(m).employees), employeeId));
  if (!hasPerEmployeeSection) throw new Error("Zoho employee report missing");

  const approved = leaves.approved.get(employeeId) ?? [];
  const pending = leaves.pending.get(employeeId) ?? [];
  const { balances, extraBalances, leaveTypes, discovered } = buildDiscoveredBalances(
    employeeId,
    employeeReport,
    reportTypes,
    typeMeta,
    [...approved, ...pending],
    config.explicitTypes,
  );
  if (config.explicitTypes ? balances.every((row) => row.remaining === null) : discovered.every((row) => row.remaining === null && row.booked === null)) {
    throw new Error("Zoho balances missing");
  }

  return {
    fetchedAt: new Date().toISOString(),
    balances,
    ...(extraBalances.length ? { extraBalances } : {}),
    ...(leaveTypes.length ? { leaveTypes } : {}),
    approved,
    ...(pending.length ? { pending } : {}),
    ...(profile ? { employee: profile } : {}),
  };
}

/** Reads leave balances, leave types, requests (approved + pending), and profile from Zoho People for a single Innovin email. */
export async function zohoLeave(email: string, year: number): Promise<ZohoLeaveResult> {
  let config: BaseConfig | null;
  try {
    config = baseConfiguration();
  } catch {
    return { state: "unmapped", message: "Zoho setup is incomplete. Ask an admin to check your employee and leave-type mapping." };
  }
  if (!config) return { state: "not-connected", message: "Zoho People is not connected. Manual snapshots remain available." };

  const normalizedEmail = email.trim().toLowerCase();
  let employeeId = "";
  let profile: ZohoEmployeeProfile | undefined;

  if (config.explicitEmployees) {
    employeeId = config.explicitEmployees[normalizedEmail] ?? "";
    if (!employeeId) return { state: "unmapped", message: "Zoho setup is incomplete. Ask an admin to check your employee and leave-type mapping." };
  } else {
    const dir = await loadDirectory(config);
    profile = dir.employees.get(normalizedEmail);
    if (profile) {
      employeeId = profile.erecno;
    } else if (dir.state === "unavailable") {
      return { state: "unavailable", message: dir.message ?? "Zoho could not be read. Showing the existing manual or policy view below." };
    } else {
      return { state: "unmapped", message: "No matching Zoho People record was found for this Innovin email." };
    }
  }

  const key = `${config.fingerprint}:${employeeId}:${year}`;
  const entry = cache.get(key) ?? { checked: 0 };
  if (entry.result && Date.now() - entry.checked < TTL) return entry.result;
  if (entry.pending) return entry.pending;
  const configured = config;
  entry.pending = (async (): Promise<ZohoLeaveResult> => {
    try {
      const data = await loadEmployeeData(configured, employeeId, year, profile);
      entry.data = data;
      return { state: "ready", message: "Read from Zoho People. Local requests are not deducted from these figures.", data };
    } catch {
      const data = entry.data && Date.now() - Date.parse(entry.data.fetchedAt) < MAX_STALE ? entry.data : undefined;
      return data
        ? { state: "stale", message: "Zoho could not be refreshed. Showing the last successful read; check Zoho before making leave decisions.", data }
        : { state: "unavailable", message: "Zoho could not be read. Showing the existing manual or policy view below." };
    }
  })();
  cache.set(key, entry);
  pruneCache(cache, 200, key);
  try {
    entry.result = await entry.pending;
    entry.checked = Date.now();
    return entry.result;
  } finally {
    entry.pending = undefined;
  }
}

export function approvedZohoLeaveOn(approved: ZohoLeaveRecord[] | undefined, date: string) {
  return approved?.find((row) => row.dates.includes(date));
}

export function pendingZohoLeaveOn(pending: ZohoLeaveRecord[] | undefined, date: string) {
  return pending?.find((row) => row.dates.includes(date));
}

type TeamApproved = Map<string, ZohoLeaveRecord[]>;
type TeamCache = { checked: number; fetched?: number; rows: TeamApproved; pending?: Promise<TeamApproved> };
const teamCache = new Map<string, TeamCache>();

async function resolveTeamIds(config: BaseConfig, emails: string[]): Promise<Map<string, { id: string; profile?: ZohoEmployeeProfile }>> {
  const result = new Map<string, { id: string; profile?: ZohoEmployeeProfile }>();
  if (config.explicitEmployees) {
    for (const email of emails) {
      const lower = email.trim().toLowerCase();
      if (Object.hasOwn(config.explicitEmployees, lower)) result.set(lower, { id: config.explicitEmployees[lower] });
    }
    return result;
  }
  const dir = await loadDirectory(config);
  for (const email of emails) {
    const lower = email.trim().toLowerCase();
    const profile = dir.employees.get(lower);
    if (profile) result.set(lower, { id: profile.erecno, profile });
  }
  return result;
}

export async function zohoTeamLeave(emails: string[], year: number): Promise<TeamApproved> {
  let config: BaseConfig | null;
  try {
    config = baseConfiguration();
  } catch {
    return new Map();
  }
  if (!config) return new Map();
  const resolved = await resolveTeamIds(config, emails);
  const targets = [...resolved.keys()].sort();
  if (targets.length === 0) return new Map();
  const key = `${config.fingerprint}:${year}:${targets.join(",")}`;
  const entry: TeamCache = teamCache.get(key) ?? { checked: 0, rows: new Map() };
  if (entry.pending) return entry.pending;
  if (Date.now() - entry.checked < TTL) return entry.rows;
  const settings = config;
  entry.pending = (async () => {
    try {
      const token = await accessToken(settings);
      const rows: TeamApproved = new Map();
      // The records endpoint accepts a list of employee IDs. Fetch only the mapped active people.
      for (let start = 0; start < targets.length; start += 30) {
        const batch = targets.slice(start, start + 30);
        const ids = batch.map((email) => resolved.get(email)!.id);
        const leaves = await fetchLeaves(settings, year, ids, token, !!settings.explicitTypes);
        for (const email of batch) rows.set(email, leaves.approved.get(resolved.get(email)!.id) ?? []);
      }
      entry.rows = rows;
      entry.fetched = Date.now();
    } catch {
      if (!entry.fetched || Date.now() - entry.fetched >= MAX_STALE) entry.rows = new Map();
    }
    entry.checked = Date.now();
    return entry.rows;
  })();
  teamCache.set(key, entry);
  pruneCache(teamCache, 30, key);
  try {
    return await entry.pending;
  } finally {
    entry.pending = undefined;
  }
}

export type TeamSummaryEntry = {
  balances: ZohoBalanceRow[];
  extraBalances: ZohoDiscoveredBalance[];
  approved: ZohoLeaveRecord[];
  pending: ZohoLeaveRecord[];
  employee?: ZohoEmployeeProfile;
};
type TeamSummaryCache = { checked: number; fetched?: number; rows: Map<string, TeamSummaryEntry>; pending?: Promise<Map<string, TeamSummaryEntry>> };
const teamSummaryCache = new Map<string, TeamSummaryCache>();

/** Batched team balances + approved/pending requests in 2 Zoho API calls per 30 active employees. */
export async function zohoTeamSummary(emails: string[], year: number): Promise<Map<string, TeamSummaryEntry>> {
  let config: BaseConfig | null;
  try {
    config = baseConfiguration();
  } catch {
    return new Map();
  }
  if (!config) return new Map();
  const resolved = await resolveTeamIds(config, emails);
  const targets = [...resolved.keys()].sort();
  if (targets.length === 0) return new Map();
  const key = `${config.fingerprint}:${year}:summary:${targets.join(",")}`;
  const entry: TeamSummaryCache = teamSummaryCache.get(key) ?? { checked: 0, rows: new Map() };
  if (entry.pending) return entry.pending;
  if (Date.now() - entry.checked < TTL) return entry.rows;
  const settings = config;
  entry.pending = (async () => {
    try {
      const token = await accessToken(settings);
      const rows = new Map<string, TeamSummaryEntry>();
      for (let start = 0; start < targets.length; start += 30) {
        const batch = targets.slice(start, start + 30);
        const ids = batch.map((email) => resolved.get(email)!.id);
        const { reportMap, reportTypes, typeMeta, leaves } = await fetchBalanceAndLeaves(settings, ids, year, token, false);
        for (const email of batch) {
          const { id, profile } = resolved.get(email)!;
          const approved = leaves.approved.get(id) ?? [];
          const pending = leaves.pending.get(id) ?? [];
          const empReport = object(reportMap[id]);
          const hasSection = Object.keys(empReport).length > 0 || Object.values(reportTypes).some((m) => Object.hasOwn(object(object(m).employees), id));
          if (!hasSection && approved.length === 0 && pending.length === 0) continue;
          const built = buildDiscoveredBalances(id, empReport, reportTypes, typeMeta, [...approved, ...pending], settings.explicitTypes);
          rows.set(email, {
            balances: built.balances,
            extraBalances: built.extraBalances,
            approved,
            pending,
            employee: profile,
          });
        }
      }
      entry.rows = rows;
      entry.fetched = Date.now();
    } catch {
      if (!entry.fetched || Date.now() - entry.fetched >= MAX_STALE) entry.rows = new Map();
    }
    entry.checked = Date.now();
    return entry.rows;
  })();
  teamSummaryCache.set(key, entry);
  pruneCache(teamSummaryCache, 30, key);
  try {
    return await entry.pending;
  } finally {
    entry.pending = undefined;
  }
}

function expandHolidayDates(from: string, to: string): string[] {
  const out: string[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  for (let i = 0; i <= 30; i++) {
    const iso = cursor.toISOString().slice(0, 10);
    if (iso > to) break;
    out.push(iso);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

function addHolidayEntries(
  rawList: unknown[],
  year: number,
  dateFormat: string,
  holidays: Record<string, string>,
  restricted: Record<string, string>,
) {
  const prefix = `${year}-`;
  for (const item of rawList) {
    const row = object(item);
    const name = textOf(row.holiday_name ?? row.Name ?? row.HolidayName ?? row.name);
    if (!name) continue;
    const isRestricted = row.is_restricted_holiday === true || row.isRestrictedHoliday === true || String(row.is_restricted_holiday ?? row.isRestrictedHoliday ?? "").toLowerCase() === "true";
    const target = isRestricted ? restricted : holidays;

    const daysObj = object(row.days);
    const dayKeys = Object.keys(daysObj);
    if (dayKeys.length > 0) {
      for (const dayKey of dayKeys) {
        const iso = normalizeDate(dayKey, dateFormat);
        const count = object(daysObj[dayKey]).holiday_count;
        if (iso && iso.startsWith(prefix) && (count === undefined || Number(count) > 0)) {
          target[iso] = name;
        }
      }
      continue;
    }

    const from = normalizeDate(row.from_date ?? row.FromDate ?? row.Date ?? row.date, dateFormat);
    if (!from) continue;
    const to = normalizeDate(row.to_date ?? row.ToDate ?? row.from_date ?? row.Date ?? row.date, dateFormat) ?? from;
    for (const iso of expandHolidayDates(from, to >= from ? to : from)) {
      if (iso.startsWith(prefix)) target[iso] = name;
    }
  }
}

/** Auto-discovers organization holidays (mandatory + restricted/optional) from Zoho People.
 * `fresh` skips the five-minute cache (Admin › Office › Sync now); a fetch already running is shared. */
export async function zohoHolidays(year: number, opts: { fresh?: boolean } = {}): Promise<ZohoHolidaysResult> {
  let config: BaseConfig | null;
  try {
    config = baseConfiguration();
  } catch {
    return { state: "unavailable", holidays: {}, restricted: {} };
  }
  if (!config) return { state: "not-connected", holidays: {}, restricted: {} };
  const key = `${config.fingerprint}:${year}`;
  const entry = holidaysCache.get(key) ?? { checked: 0 };
  if (!opts.fresh && entry.result && Date.now() - entry.checked < TTL) return entry.result;
  if (entry.pending) return entry.pending;
  const settings = config;
  entry.pending = (async (): Promise<ZohoHolidaysResult> => {
    try {
      const token = await accessToken(settings);
      let body: Record<string, unknown> | null = null;
      try {
        body = await read(
          settings,
          "/people/api/v3/leave-tracker/holidays",
          {
            from_date: dateForRequest(`${year}-01-01`, settings.dateFormat),
            to_date: dateForRequest(`${year}-12-31`, settings.dateFormat),
            ...portalParam(settings),
          },
          token,
        );
      } catch {
        body = await read(settings, "/people/api/leave/v2/holidays/get", { ...portalParam(settings) }, token);
      }
      const list = Array.isArray(body.data) ? body.data : Array.isArray(body.items) ? body.items : Array.isArray(object(body.response).result) ? (object(body.response).result as unknown[]) : [];
      const holidays: Record<string, string> = {};
      const restricted: Record<string, string> = {};
      addHolidayEntries(list, year, settings.dateFormat, holidays, restricted);
      const sortRecord = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).sort(([a], [b]) => a.localeCompare(b)));
      const sortedHolidays = sortRecord(holidays);
      const sortedRestricted = sortRecord(restricted);
      const fetchedAt = new Date().toISOString();
      entry.holidays = sortedHolidays;
      entry.restricted = sortedRestricted;
      entry.fetchedAt = fetchedAt;
      return { state: "ready", holidays: sortedHolidays, restricted: sortedRestricted, fetchedAt };
    } catch {
      const fresh = entry.holidays && entry.fetchedAt && Date.now() - Date.parse(entry.fetchedAt) < MAX_STALE;
      return fresh && entry.holidays
        ? { state: "stale", holidays: entry.holidays, restricted: entry.restricted ?? {}, fetchedAt: entry.fetchedAt }
        : { state: "unavailable", holidays: {}, restricted: {} };
    }
  })();
  holidaysCache.set(key, entry);
  pruneCache(holidaysCache, 20, key);
  try {
    entry.result = await entry.pending;
    entry.checked = Date.now();
    return entry.result;
  } finally {
    entry.pending = undefined;
  }
}

/** Reads per-day attendance check-in/out summary from Zoho People when attendance scope is enabled. */
export async function zohoAttendance(email: string, from: string, to: string): Promise<ZohoAttendanceResult> {
  let config: BaseConfig | null;
  try {
    config = baseConfiguration();
  } catch {
    return { state: "unmapped", entries: [] };
  }
  if (!config) return { state: "not-connected", entries: [] };
  const normalizedEmail = email.trim().toLowerCase();
  const key = `${config.fingerprint}:${normalizedEmail}:${from}:${to}`;
  const entry = attendanceCache.get(key) ?? { checked: 0 };
  if (entry.result && Date.now() - entry.checked < TTL) return entry.result;
  if (entry.pending) return entry.pending;
  const settings = config;
  entry.pending = (async (): Promise<ZohoAttendanceResult> => {
    try {
      const token = await accessToken(settings);
      const body = await read(
        settings,
        "/people/api/attendance/getUserReport",
        {
          sdate: dateForRequest(from, settings.dateFormat),
          edate: dateForRequest(to, settings.dateFormat),
          dateFormat: settings.dateFormat,
          emailId: normalizedEmail,
        },
        token,
      );
      const respResult = object(body.response).result;
      const container = Array.isArray(respResult) ? object(respResult[0]) : object(body);
      const entries: ZohoAttendanceEntry[] = [];
      for (const [rawDate, val] of Object.entries(container)) {
        const iso = normalizeDate(rawDate, settings.dateFormat);
        if (!iso || iso < from || iso > to) continue;
        const row = object(val);
        const status = textOf(row.Status ?? row.status);
        const checkIn = textOf(row.FirstIn ?? row.firstIn ?? row.CheckIn);
        const checkOut = textOf(row.LastOut ?? row.lastOut ?? row.CheckOut);
        const totalHours = textOf(row.TotalHours ?? row.WorkingHours ?? row.totalHours);
        if (!status && !checkIn && !checkOut) continue;
        entries.push({ date: iso, status, checkIn, checkOut, totalHours });
      }
      entries.sort((a, b) => a.date.localeCompare(b.date));
      const fetchedAt = new Date().toISOString();
      entry.entries = entries;
      entry.fetchedAt = fetchedAt;
      return { state: "ready", entries, fetchedAt };
    } catch {
      const fresh = entry.entries && entry.fetchedAt && Date.now() - Date.parse(entry.fetchedAt) < MAX_STALE;
      return fresh && entry.entries
        ? { state: "stale", entries: entry.entries, fetchedAt: entry.fetchedAt }
        : { state: "unavailable", entries: [] };
    }
  })();
  attendanceCache.set(key, entry);
  pruneCache(attendanceCache, 100, key);
  try {
    entry.result = await entry.pending;
    entry.checked = Date.now();
    return entry.result;
  } finally {
    entry.pending = undefined;
  }
}
