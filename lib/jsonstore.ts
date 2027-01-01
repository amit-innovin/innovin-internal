import { promises as fs } from "fs";
import path from "path";
import { SNACK_ORDER_KEY } from "./snacks-rules";
import type { SnackOrder } from "./types";
import { STEP_GOAL } from "./steps";
import type {
  NoticeRow,
  NoticeReaction,
  AnnouncementRow,
  AttendanceRow,
  AwayRow,
  EmployeeRow,
  EventRow,
  GrievanceRow,
  LeaveBalanceRow,
  PushSubscriptionRow,
  RsvpRow,
  StepsRow,
  Store,
  UsageEventRow,
  WifiCheckRow,
  WifiRow,
  WorkspaceProfile,
 AttendanceChangeRow, CheckinNudgeRow, SnoozeRow, PublishNudgeRow, AuditRow, PollVote, TeaRow, SnackItem, SnackVote, BookRow, ReadingRow, PlanOverrideRow, ClosedDayRow, ClaimFileRow, ClaimRow, FixRequestRow, DeviceFileRow, DeviceLogRow, DeviceRow, HiRow, CalendarTokenRow, EventInviteRow, PhotoRow } from "./types";

// Local/dev persistence: a flat JSON file. Used only when DATABASE_URL is unset — never on
// serverless (see store.ts). DATA_FILE lets tests point at an isolated file.
const file = () => process.env.DATA_FILE || path.join(process.cwd(), "data", "store.json");

type DB = {
  notices: NoticeRow[];
  noticeReactions: NoticeReaction[];
  attendance: AttendanceRow[];
  grievances: GrievanceRow[];
  wifi: WifiRow[];
  wifiChecks: WifiCheckRow[];
  usageEvents: UsageEventRow[];
  announcements: AnnouncementRow[];
  employees: EmployeeRow[];
  away: AwayRow[];
  events: EventRow[];
  rsvps: RsvpRow[];
  leaveBalances: LeaveBalanceRow[];
  pushSubscriptions: PushSubscriptionRow[];
  steps: StepsRow[];
  workspaceProfiles: WorkspaceProfile[];
  attendanceChanges: AttendanceChangeRow[];
  pollVotes: PollVote[];
  tea: TeaRow[];
  snacks: SnackItem[];
  snackVotes: SnackVote[];
  books: BookRow[];
  readings: ReadingRow[];
  planOverrides: PlanOverrideRow[];
  closedDays: ClosedDayRow[];
  fixRequests: FixRequestRow[];
  claims: ClaimRow[];
  claimFiles: (ClaimFileRow & { data: string | null })[];
  photos: (PhotoRow & { data: string | null })[];
  devices: DeviceRow[];
  deviceLog: DeviceLogRow[];
  deviceFiles: (DeviceFileRow & { data: string | null })[];
  announcementAcks: { announcementId: string; email: string; at: string }[];
  snackPicks: { date: string; voterRef: string; itemId: string; backupId?: string | null }[];
  settings: Record<string, unknown>;
  nudges: { date: string; from: string; to: string }[];
  checkinNudges: CheckinNudgeRow[];
  snoozes: SnoozeRow[];
  publishNudges: PublishNudgeRow[];
  audit: AuditRow[];
  noticeReports: { noticeId: string; reporterRef: string; at: string }[];
  hi: HiRow[];
  calendarTokens: CalendarTokenRow[];
  eventInvites: EventInviteRow[];
};

// "owner" is the retired top role; such rows (old local data files) are admins now.
// Rows from before the opt-out flag: a birthday someone chose not to show stays hidden.
type LegacyEmployee = EmployeeRow & { showBirthday?: boolean };
const readEmployee = ({ showBirthday, ...e }: LegacyEmployee): EmployeeRow => ({ ...e, hideBirthday: e.hideBirthday ?? (!!e.birthday && showBirthday === false), role: e.role === "admin" || (e.role as string) === "owner" ? "admin" : "member", stepsOffset: e.stepsOffset ?? 0, officeDays: e.officeDays ?? [], officeExempt: e.officeExempt ?? false, birthday: e.birthday ?? null, feedSeenAt: e.feedSeenAt ?? null, stepsLeague: e.stepsLeague ?? false, sayHi: e.sayHi ?? false, leftOn: e.leftOn ?? null, pic: e.pic ?? null });
// Older Wi-Fi rows predate names and statuses: fill the missing fields with null, as Postgres does.
const readWifi = (r: WifiRow): WifiRow => ({
  ...r, area: r.area ?? null, email: r.email ?? null, issue: r.issue ?? null, delayMs: r.delayMs ?? null, status: r.status ?? null,
  ackAt: r.ackAt ?? null, ackBy: r.ackBy ?? null, fixedAt: r.fixedAt ?? null, fixedBy: r.fixedBy ?? null, fixNote: r.fixNote ?? null,
  followUp: r.followUp ?? null, followUpAt: r.followUpAt ?? null, followUpBy: r.followUpBy ?? null,
  reply: r.reply ?? null, replyNote: r.replyNote ?? null, replyAt: r.replyAt ?? null, reopenedAt: r.reopenedAt ?? null,
});
const readAnnouncement = (a: AnnouncementRow): AnnouncementRow => ({ ...a, important: a.important ?? false, authorName: a.authorName ?? null, authorEmail: a.authorEmail ?? null, pinnedUntil: a.pinnedUntil ?? null, editedAt: a.editedAt ?? null });
// Older rows have no menu fields: read them with the same defaults Postgres gives.
const snackRow = (s: SnackItem): SnackItem => ({ ...s, price: s.price ?? null, section: s.section ?? null, veg: s.veg ?? true, emoji: s.emoji ?? null, minQty: s.minQty ?? null, offOn: s.offOn ?? null, photo: s.photo ?? null });
const empty = (): DB => ({ notices: [], noticeReactions: [], attendance: [], grievances: [], wifi: [], wifiChecks: [], usageEvents: [], announcements: [], employees: [], away: [], events: [], rsvps: [], leaveBalances: [], pushSubscriptions: [], steps: [], workspaceProfiles: [], attendanceChanges: [], pollVotes: [], tea: [], snacks: [], snackVotes: [], books: [], readings: [], planOverrides: [], closedDays: [], fixRequests: [], claims: [], claimFiles: [], photos: [], devices: [], deviceLog: [], deviceFiles: [], announcementAcks: [], snackPicks: [], settings: {}, nudges: [], checkinNudges: [], snoozes: [], publishNudges: [], audit: [], noticeReports: [], hi: [], calendarTokens: [], eventInvites: [] });

const newestFirst = (a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt);

// A missing file is an empty store; a corrupt file is an error and is never silently overwritten.
async function read(): Promise<DB> {
  let raw: string;
  try {
    raw = await fs.readFile(/* turbopackIgnore: true */ file(), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return empty();
    throw err;
  }
  const db: DB = { ...empty(), ...JSON.parse(raw) };
  // One-time migration: scrub any device-linked submitter refs ever written, so the
  // file can't be joined against away to de-anonymize old submissions.
  let dirty = false;
  // Upgrade old workspace declarations once. Explicit null means intentionally cleared.
  for (const row of db.attendance) {
    if (row.declaredMode !== undefined) continue;
    const profile = db.workspaceProfiles.find(p => p.email === row.email && p.presenceDate === row.date);
    row.declaredMode = profile?.mode === "office" || profile?.mode === "remote" ? profile.mode : null;
    dirty = true;
  }

  for (const g of db.grievances) {
    if (g.submitterRef !== "anon") {
      g.submitterRef = "anon";
      dirty = true;
    }
  }
  if (dirty) await write(db);
  return db;
}

// Atomic replace: write a temp file, then rename it over the original.
async function write(db: DB) {
  const target = file();
  await fs.mkdir(/* turbopackIgnore: true */ path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(/* turbopackIgnore: true */ tmp, JSON.stringify(db, null, 2));
  await fs.rename(/* turbopackIgnore: true */ tmp, target);
}

// Every operation runs through one queue so concurrent requests can't interleave
// read-modify-write cycles and lose updates.
let queue: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

// Load, let `fn` mutate, and persist only when it reports a change.
const mutate = <T>(fn: (db: DB) => { result: T; changed: boolean }) =>
  locked(async () => {
    const db = await read();
    const { result, changed } = fn(db);
    if (changed) await write(db);
    return result;
  });

const query = <T>(fn: (db: DB) => T) => locked(async () => fn(await read()));

export const jsonStore: Store = {
  addNotice: (row) => mutate((db) => {
    const safe = row.anonymous ? { ...row, authorEmail: null, authorName: null } : row;
    db.notices.push(safe);
    return { result: safe, changed: true };
  }),
  listNotices: (limit, filter) => query((db) => db.notices
    .filter((n) => (!filter?.kinds || filter.kinds.includes(n.kind))
      && (filter?.occasion === "only" ? !!n.occasion : filter?.occasion === "exclude" ? !n.occasion : true))
    .sort(newestFirst).slice(0, limit)),
  updateNotice: (id, patch) => mutate((db) => {
    const n = db.notices.find((x) => x.id === id);
    if (!n) return { result: false, changed: false };
    // Only these keys, so a patch can never rewrite the author or the text.
    for (const k of ["status", "reply", "decidedAt"] as const) if (patch[k] !== undefined) (n as Record<string, unknown>)[k] = patch[k];
    return { result: true, changed: true };
  }),
  deleteNotice: (id) => mutate((db) => {
    const exists = db.notices.some(n => n.id === id);
    db.notices = db.notices.filter(n => n.id !== id);
    db.noticeReactions = db.noticeReactions.filter(n => n.noticeId !== id);
    db.pollVotes = db.pollVotes.filter(v => v.noticeId !== id);
    db.noticeReports = db.noticeReports.filter(r => r.noticeId !== id);
    return { result: exists, changed: exists };
  }),
  toggleNoticeReaction: (id, email, emoji) => mutate((db) => {
    if (!db.notices.some(n => n.id === id)) return { result: false, changed: false };
    const i = db.noticeReactions.findIndex(n => n.noticeId === id && n.email === email && n.emoji === emoji);
    if (i >= 0) db.noticeReactions.splice(i, 1);
    else db.noticeReactions.push({ noticeId: id, email, emoji });
    return { result: true, changed: true };
  }),
  listNoticeReactions: (ids) => query((db) => db.noticeReactions.filter(n => ids.includes(n.noticeId))),
  getWorkspaceProfile: (email) => query((db) => db.workspaceProfiles.find((p) => p.email === email) ?? null),
  listWorkspaceProfiles: () => query((db) => db.workspaceProfiles),
  saveWorkspaceProfile: (email, patch) => mutate((db) => {
    let profile = db.workspaceProfiles.find((p) => p.email === email);
    if (!profile) {
      profile = { email, designation: "", department: "", project: "", floor: "", desk: "", focus: "", mode: null, presenceDate: "" };
      db.workspaceProfiles.push(profile);
    }
    Object.assign(profile, patch, { email });
    return { result: profile, changed: true };
  }),
  // One row per person per day: a fresh check-in reopens the day's row (back in = in again),
  // so the row's checkInAt is always the most recent arrival.
  checkIn: (row) =>
    mutate((db) => {
      const existing = db.attendance.find((r) => r.email === row.email && r.date === row.date);
      if (existing) {
        const closed = Boolean(existing.checkedOut || existing.checkOutAt);
        if (!closed) {
          if (row.declaredMode !== undefined) existing.declaredMode = row.declaredMode;
          return { result: existing, changed: row.declaredMode !== undefined };
        }
        Object.assign(existing, {
          checkInAt: row.checkInAt,
          checkOutAt: null,
          checkedOut: false,
          lat: row.lat,
          lng: row.lng,
          accuracyM: row.accuracyM,
          declaredMode: row.declaredMode ?? null,
        });
        return { result: existing, changed: true };
      }
      const normalized = { ...row, declaredMode: row.declaredMode ?? null, checkedOut: Boolean(row.checkedOut || row.checkOutAt) };
      db.attendance.unshift(normalized);
      return { result: normalized, changed: true };
    }),
  votePoll: (noticeId, email, option) =>
    mutate((db) => {
      if (!db.notices.some((n) => n.id === noticeId)) return { result: false, changed: false };
      db.pollVotes = db.pollVotes.filter((v) => !(v.noticeId === noticeId && v.email === email));
      if (option !== null) db.pollVotes.push({ noticeId, email, option });
      return { result: true, changed: true };
    }),
  listPollVotes: (ids) => query((db) => db.pollVotes.filter((v) => ids.includes(v.noticeId))),
  // The afternoon round, for callers from before rounds existed.
  setTea: (date, email, going) => jsonStore.setTeaAnswer(date, "pm", email, going ? true : null),
  listTea: (date) => query((db) => db.tea.filter((t) => t.date === date && (t.round ?? "pm") === "pm" && (t.going ?? true)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
  setTeaAnswer: (date, round, email, going) =>
    mutate((db) => {
      const prev = db.tea.find((t) => t.date === date && (t.round ?? "pm") === round && t.email === email);
      db.tea = db.tea.filter((t) => !(t.date === date && (t.round ?? "pm") === round && t.email === email));
      if (going !== null) db.tea.push({ date, round, email, going, createdAt: prev?.createdAt ?? new Date().toISOString() });
      return { result: undefined, changed: true };
    }),
  listTeaAnswers: (date) => query((db) => db.tea.filter((t) => t.date === date).map((t) => ({ date: t.date, round: t.round ?? "pm", email: t.email, going: t.going ?? true, createdAt: t.createdAt })).sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
  setSnackPick: (date, voterRef, itemId, backupId = null) =>
    mutate((db) => {
      db.snackPicks = db.snackPicks.filter((p) => !(p.date === date && p.voterRef === voterRef));
      if (itemId !== null) db.snackPicks.push({ date, voterRef, itemId, backupId });
      return { result: undefined, changed: true };
    }),
  setSnackOrder: (date, at) => mutate((db) => {
    const order = db.settings[SNACK_ORDER_KEY] as SnackOrder | null | undefined;
    if ((at && order?.date === date) || (!at && order?.date !== date)) return { result: undefined, changed: false };
    if (at) {
      const picked = new Set(db.snackPicks.filter((pick) => pick.date === date).map((pick) => pick.itemId));
      const previous: Record<string, string | null> = {};
      for (const item of db.snacks) {
        if (item.status !== "shelf" || !picked.has(item.id)) continue;
        previous[item.id] = item.orderedAt ?? null;
        item.orderedAt = at;
      }
      db.settings[SNACK_ORDER_KEY] = { date, at, previous } satisfies SnackOrder;
    } else if (order) {
      for (const item of db.snacks) {
        if (item.status === "shelf" && item.orderedAt === order.at && (!order.previous || Object.hasOwn(order.previous, item.id))) {
          item.orderedAt = order.previous?.[item.id] ?? null;
        }
      }
      db.settings[SNACK_ORDER_KEY] = null;
    }
    return { result: undefined, changed: true };
  }),
  listSnackPicks: (date) => query((db) => db.snackPicks.filter((p) => p.date === date).map(({ itemId, voterRef, backupId }) => ({ itemId, voterRef, backupId: backupId ?? null }))),
  getSetting: <T,>(key: string) => query((db) => (key in db.settings ? (db.settings[key] as T) : null)),
  setSetting: (key, value) => mutate((db) => { db.settings[key] = value; return { result: undefined, changed: true }; }),
  addSnack: (row) => mutate((db) => { db.snacks.push(row); return { result: row, changed: true }; }),
  getSnack: (id) => query((db) => { const s = db.snacks.find((x) => x.id === id); return s ? snackRow(s) : null; }),
  listSnacks: () => query((db) => [...db.snacks].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(snackRow)),
  setSnackStatus: (id, status, orderedAt) =>
    mutate((db) => {
      const row = db.snacks.find((s) => s.id === id);
      if (row) Object.assign(row, { status, orderedAt });
      return { result: !!row, changed: !!row };
    }),
  updateSnack: (id, patch) =>
    mutate((db) => {
      const row = db.snacks.find((s) => s.id === id);
      if (row) for (const [k, v] of Object.entries(patch)) if (v !== undefined) (row as Record<string, unknown>)[k] = v;
      return { result: !!row, changed: !!row };
    }),
  toggleSnackVote: (itemId, voterRef) =>
    mutate((db) => {
      if (!db.snacks.some((s) => s.id === itemId)) return { result: null, changed: false };
      const i = db.snackVotes.findIndex((v) => v.itemId === itemId && v.voterRef === voterRef);
      if (i >= 0) db.snackVotes.splice(i, 1);
      else db.snackVotes.push({ itemId, voterRef });
      return { result: i < 0, changed: true };
    }),
  listSnackVotes: () => query((db) => db.snackVotes),
  clearSnackVotes: (itemId) => mutate((db) => { db.snackVotes = db.snackVotes.filter((v) => v.itemId !== itemId); return { result: undefined, changed: true }; }),
  addBook: (row) => mutate((db) => { db.books.push(row); return { result: row, changed: true }; }),
  listBooks: () => query((db) => [...db.books].sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
  setReading: (row) =>
    mutate((db) => {
      db.readings = db.readings.filter((r) => !(r.email === row.email && r.bookId === row.bookId));
      db.readings.push(row);
      return { result: row, changed: true };
    }),
  clearReading: (email, bookId) => mutate((db) => { db.readings = db.readings.filter((r) => !(r.email === email && r.bookId === bookId)); return { result: undefined, changed: true }; }),
  listReadings: () => query((db) => db.readings),
  setBirthday: (email, birthday) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email) as LegacyEmployee | undefined;
      // Pin the legacy opt-out before the date changes, so a new date never un-hides it.
      if (row) Object.assign(row, { hideBirthday: readEmployee(row).hideBirthday, birthday });
      return { result: !!row, changed: !!row };
    }),
  setBirthdayHidden: (email, hidden) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.hideBirthday = hidden;
      return { result: !!row, changed: !!row };
    }),
  markDay: (row) =>
    mutate((db) => {
      const next = {
        checkInAt: row.checkInAt,
        checkOutAt: null,
        checkedOut: Boolean(row.checkedOut),
        officeAt: row.officeAt ?? null,
        lat: row.lat,
        lng: row.lng,
        accuracyM: row.accuracyM,
        declaredMode: row.declaredMode ?? null,
        source: row.source ?? null,
      };
      const existing = db.attendance.find((r) => r.email === row.email && r.date === row.date);
      if (existing) {
        Object.assign(existing, next);
        return { result: existing, changed: true };
      }
      const created = { ...row, ...next };
      db.attendance.unshift(created);
      return { result: created, changed: true };
    }),
  clearDay: (email, date) =>
    mutate((db) => {
      const before = db.attendance.length;
      db.attendance = db.attendance.filter((r) => !(r.email === email && r.date === date));
      return { result: db.attendance.length < before, changed: db.attendance.length < before };
    }),
  addAttendanceChange: (row) =>
    mutate((db) => {
      db.attendanceChanges.unshift(row);
      return { result: row, changed: true };
    }),
  listAttendanceChanges: (email, limit) =>
    query((db) => db.attendanceChanges.filter((c) => c.email === email).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)),
  setOfficeExempt: (email, exempt) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.officeExempt = exempt;
      return { result: !!row, changed: !!row };
    }),
  setPlanOverride: (email, date, planned) =>
    mutate((db) => {
      db.planOverrides = db.planOverrides.filter((r) => !(r.email === email && r.date === date));
      if (planned !== null) db.planOverrides.push({ email, date, planned });
      return { result: undefined, changed: true };
    }),
  listPlanOverrides: (email, from, to) =>
    query((db) => db.planOverrides.filter((r) => r.email === email && r.date >= from && r.date <= to).sort((a, b) => a.date.localeCompare(b.date))),
  listPlanOverridesOn: (date) => query((db) => db.planOverrides.filter((r) => r.date === date)),
  listClosedDays: (from, to) => query((db) => db.closedDays.filter((r) => r.date >= from && r.date <= to).sort((a, b) => a.date.localeCompare(b.date))),
  addClosedDay: (row) =>
    mutate((db) => {
      if (db.closedDays.some((r) => r.date === row.date)) return { result: false, changed: false };
      db.closedDays.push(row);
      return { result: true, changed: true };
    }),
  removeClosedDay: (date) =>
    mutate((db) => {
      const before = db.closedDays.length;
      db.closedDays = db.closedDays.filter((r) => r.date !== date);
      return { result: db.closedDays.length < before, changed: db.closedDays.length < before };
    }),
  listClaims: (email) => query((db) => db.claims.filter((c) => !email || c.email.toLowerCase() === email.toLowerCase()).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))),
  getClaim: (id) => query((db) => db.claims.find((c) => c.id === id) ?? null),
  addClaim: (row) => mutate((db) => { db.claims.push(row); return { result: undefined, changed: true }; }),
  updateClaim: (id, from, patch, updatedAt) =>
    mutate((db) => {
      const row = db.claims.find((c) => c.id === id);
      if (!row || !from.includes(row.status)) return { result: null, changed: false };
      Object.assign(row, patch, { updatedAt });
      return { result: { ...row }, changed: true };
    }),
  addFixRequest: (row) =>
    mutate((db) => {
      if (db.fixRequests.some((f) => f.status === "pending" && f.date === row.date && f.email.toLowerCase() === row.email.toLowerCase())) return { result: null, changed: false };
      db.fixRequests.push({ ...row });
      return { result: { ...row }, changed: true };
    }),
  listFixRequests: ({ email, status }) => query((db) => db.fixRequests.filter((f) => (!email || f.email.toLowerCase() === email.toLowerCase()) && (!status || f.status === status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)).map((f) => ({ ...f }))),
  getFixRequest: (id) => query((db) => { const f = db.fixRequests.find((x) => x.id === id); return f ? { ...f } : null; }),
  decideFixRequest: (id, from, patch) =>
    mutate((db) => {
      const row = db.fixRequests.find((f) => f.id === id);
      if (!row || row.status !== from) return { result: false, changed: false };
      Object.assign(row, patch);
      return { result: true, changed: true };
    }),
  addClaimFile: (row, data) => mutate((db) => { db.claimFiles.push({ ...row, data }); return { result: undefined, changed: true }; }),
  listClaimFiles: (ids) => query((db) => db.claimFiles.filter((f) => ids.includes(f.claimId)).map(({ data: _data, ...row }) => row).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))),
  getClaimFile: (id) => query((db) => { const f = db.claimFiles.find((x) => x.id === id); if (!f) return null; const { data, ...row } = f; return { row, data }; }),
  listDevices: () => query((db) => [...db.devices].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))),
  getDevice: (id) => query((db) => db.devices.find((d) => d.id === id) ?? null),
  addDevice: (row) => mutate((db) => { db.devices.push(row); return { result: undefined, changed: true }; }),
  updateDevice: (id, patch, updatedAt) =>
    mutate((db) => {
      const row = db.devices.find((d) => d.id === id);
      if (!row) return { result: null, changed: false };
      Object.assign(row, patch, { updatedAt });
      return { result: { ...row }, changed: true };
    }),
  removeDevice: (id) =>
    mutate((db) => {
      const before = db.devices.length;
      db.devices = db.devices.filter((d) => d.id !== id);
      return { result: db.devices.length < before, changed: db.devices.length < before };
    }),
  addDeviceLog: (row) => mutate((db) => { db.deviceLog.push(row); return { result: undefined, changed: true }; }),
  listDeviceLog: (ids, limit) =>
    query((db) => db.deviceLog.filter((l) => !ids || ids.includes(l.deviceId)).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)).slice(0, limit)),
  addDeviceFile: (row, data) => mutate((db) => { db.deviceFiles.push({ ...row, data }); return { result: undefined, changed: true }; }),
  listDeviceFiles: (ids) => query((db) => db.deviceFiles.filter((f) => ids.includes(f.deviceId)).map(({ data: _data, ...row }) => row).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))),
  getDeviceFile: (id) => query((db) => { const f = db.deviceFiles.find((x) => x.id === id); if (!f) return null; const { data, ...row } = f; return { row, data }; }),
  setOfficeDays: (email, days) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.officeDays = [...days].sort((a, b) => a - b);
      return { result: !!row, changed: !!row };
    }),
  checkOut: (email, date, at = null) =>
    mutate((db) => {
      const open = db.attendance.find((r) => r.email === email && r.date === date && !r.checkedOut && !r.checkOutAt);
      if (open) {
        open.checkedOut = true;
        open.checkOutAt = at ?? null;
      }
      return { result: open ?? null, changed: !!open };
    }),
  getAttendance: (email, date) =>
    query(
      (db) => {
        const row =
          db.attendance
            .filter((r) => r.email === email && r.date === date)
            .sort((a, b) => Number(!a.checkedOut && !a.checkOutAt) - Number(!b.checkedOut && !b.checkOutAt) || b.checkInAt.localeCompare(a.checkInAt))[0] ?? null;
        return row ? { ...row, checkedOut: Boolean(row.checkedOut || row.checkOutAt) } : null;
      },
    ),
  listAttendanceRange: (email, fromDate, toDate) =>
    query((db) =>
      db.attendance
        .filter((r) => r.email === email && r.date >= fromDate && r.date <= toDate)
        .sort((a, b) => a.date.localeCompare(b.date) || a.checkInAt.localeCompare(b.checkInAt))
        .map((r) => ({ ...r, checkedOut: Boolean(r.checkedOut || r.checkOutAt) })),
    ),
  listAttendance: (date) =>
    query((db) =>
      db.attendance
        .filter((r) => r.date === date)
        .sort((a, b) => a.checkInAt.localeCompare(b.checkInAt))
        .map((r) => ({ ...r, checkedOut: Boolean(r.checkedOut || r.checkOutAt) })),
    ),

  addGrievance: (row) =>
    mutate((db) => {
      // Never persist a device-linked ref — "anonymous" must survive a DB leak.
      const safe = { ...row, submitterRef: "anon", topic: row.topic ?? null, reply: row.reply ?? null };
      db.grievances.unshift(safe);
      return { result: safe, changed: true };
    }),
  setGrievanceStatus: (id, status) =>
    mutate((db) => {
      const row = db.grievances.find((r) => r.id === id);
      if (row) { row.status = status; row.updatedAt = new Date().toISOString(); }
      return { result: !!row, changed: !!row };
    }),
  setGrievanceReply: (id, reply) =>
    mutate((db) => {
      const row = db.grievances.find((r) => r.id === id);
      if (row) { row.reply = reply; row.updatedAt = new Date().toISOString(); }
      return { result: !!row, changed: !!row };
    }),
  addNoticeReport: (noticeId, reporterRef) =>
    mutate((db) => {
      if (db.noticeReports.some((r) => r.noticeId === noticeId && r.reporterRef === reporterRef)) return { result: false, changed: false };
      db.noticeReports.push({ noticeId, reporterRef, at: new Date().toISOString() });
      return { result: true, changed: true };
    }),
  clearNoticeReports: (noticeId) => mutate((db) => { db.noticeReports = db.noticeReports.filter((r) => r.noticeId !== noticeId); return { result: undefined, changed: true }; }),
  countNoticeReports: () => query((db) => db.noticeReports.reduce<Record<string, number>>((m, r) => ({ ...m, [r.noticeId]: (m[r.noticeId] ?? 0) + 1 }), {})),
  listGrievances: () =>
    // Urgent floats above everything else, then newest first.
    query((db) => db.grievances.sort((a, b) => Number(b.urgent) - Number(a.urgent) || newestFirst(a, b))),
  listGrievancesByIds: (ids, limit) =>
    query((db) =>
      db.grievances
        .filter((r) => ids.includes(r.id))
        .sort(newestFirst)
        .slice(0, limit),
    ),

  addWifi: (row) =>
    mutate((db) => {
      db.wifi.unshift(row);
      return { result: readWifi(row), changed: true };
    }),
  updateWifi: (id, email, patch) =>
    mutate((db) => {
      const row = db.wifi.find((r) => r.id === id && r.email === email && r.status === "new");
      if (!row) return { result: null, changed: false };
      row.area = patch.area;
      row.note = patch.note;
      return { result: readWifi(row), changed: true };
    }),
  listWifi: (limit) => query((db) => db.wifi.sort(newestFirst).slice(0, limit).map(readWifi)),
  listWifiByEmail: (email, limit) => query((db) => db.wifi.filter((r) => r.email === email).sort(newestFirst).slice(0, limit).map(readWifi)),
  setWifiStatus: (ids, to, by, at, note) =>
    mutate((db) => {
      const from = to === "ack" ? ["new"] : ["new", "ack"];
      const changed = db.wifi.filter((r) => ids.includes(r.id) && !!r.status && from.includes(r.status));
      for (const r of changed) {
        if (to === "ack") Object.assign(r, { status: "ack", ackAt: at, ackBy: by });
        else Object.assign(r, { status: "fixed", ackAt: r.ackAt ?? at, ackBy: r.ackBy ?? by, fixedAt: at, fixedBy: by, fixNote: note ?? null });
      }
      return { result: changed.map(readWifi), changed: changed.length > 0 };
    }),
  setWifiFollowUp: (id, text, by, at) =>
    mutate((db) => {
      const row = db.wifi.find((r) => r.id === id && !!r.email);
      if (!row) return { result: null, changed: false };
      Object.assign(row, { followUp: text, followUpBy: by, followUpAt: at });
      return { result: readWifi(row), changed: true };
    }),
  replyWifi: (id, email, reply, note, at) =>
    mutate((db) => {
      const row = db.wifi.find((r) => r.id === id && !!r.email && r.email === email && !!r.status && (r.status !== "new" || !!r.followUp));
      if (!row) return { result: null, changed: false };
      Object.assign(row, { reply, replyNote: note, replyAt: at });
      if (reply === "still" && row.status === "fixed") Object.assign(row, { status: "new", reopenedAt: at });
      return { result: readWifi(row), changed: true };
    }),
  addWifiCheck: (row) =>
    mutate((db) => {
      db.wifiChecks.unshift(row);
      return { result: { ...row }, changed: true };
    }),
  setWifiCheckArea: (id, email, area, sinceIso) =>
    mutate((db) => {
      const row = db.wifiChecks.find((c) => c.id === id && c.email === email && c.createdAt >= sinceIso);
      if (!row) return { result: null, changed: false };
      row.area = area;
      return { result: { ...row }, changed: true };
    }),
  listWifiChecks: (sinceIso) => query((db) => db.wifiChecks.filter((c) => c.createdAt >= sinceIso).sort(newestFirst).map((c) => ({ ...c }))),
  listWifiChecksByEmail: (email, limit) => query((db) => db.wifiChecks.filter((c) => c.email === email).sort(newestFirst).slice(0, limit).map((c) => ({ ...c }))),

  addUsageEvents: (rows) =>
    rows.length === 0
      ? Promise.resolve()
      : mutate((db) => {
          db.usageEvents.push(...rows);
          return { result: undefined, changed: true };
        }),
  listUsageEvents: (fromIso, limit) =>
    query((db) =>
      db.usageEvents
        .filter((r) => r.at >= fromIso)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, limit),
    ),
  pruneUsageEvents: (beforeIso) =>
    mutate((db) => {
      const before = db.usageEvents.length;
      db.usageEvents = db.usageEvents.filter((r) => r.at >= beforeIso);
      const n = before - db.usageEvents.length;
      return { result: n, changed: n > 0 };
    }),

  addAnnouncement: (row) =>
    mutate((db) => {
      db.announcements.unshift(row);
      return { result: row, changed: true };
    }),
  getAnnouncement: id=>query(db=>{const a=db.announcements.find(a=>a.id===id);return a?readAnnouncement(a):null;}),
  deleteAnnouncement: (id) =>
    mutate((db) => {
      const before = db.announcements.length;
      db.announcements = db.announcements.filter((r) => r.id !== id);
      db.announcementAcks = db.announcementAcks.filter((a) => a.announcementId !== id);
      return { result: undefined, changed: db.announcements.length < before };
    }),
  listAnnouncements: (limit) => query((db) => db.announcements.sort(newestFirst).slice(0, limit).map(readAnnouncement)),
  ackAnnouncement: (id, email) =>
    mutate((db) => {
      if (db.announcementAcks.some((a) => a.announcementId === id && a.email === email)) return { result: undefined, changed: false };
      db.announcementAcks.push({ announcementId: id, email, at: new Date().toISOString() });
      return { result: undefined, changed: true };
    }),
  listAckedAnnouncementIds: (email) => query((db) => db.announcementAcks.filter((a) => a.email === email).map((a) => a.announcementId)),
  // People marked as left don't count as readers.
  countAnnouncementAcks: (ids) => query((db) => {
    const left = new Set(db.employees.filter((e) => e.leftOn).map((e) => e.email));
    return Object.fromEntries(ids.map((id) => [id, db.announcementAcks.filter((a) => a.announcementId === id && !left.has(a.email)).length]));
  }),
  listAnnouncementAcks: (ids) => query((db) => {
    const left = new Set(db.employees.filter((e) => e.leftOn).map((e) => e.email));
    const want = new Set(ids);
    return db.announcementAcks.filter((a) => want.has(a.announcementId) && !left.has(a.email)).map((a) => ({ id: a.announcementId, email: a.email }));
  }),
  editAnnouncement: (id, patch, resetAcks) =>
    mutate((db) => {
      const row = db.announcements.find((a) => a.id === id);
      if (!row) return { result: null, changed: false };
      Object.assign(row, patch);
      if (resetAcks) db.announcementAcks = db.announcementAcks.filter((a) => a.announcementId !== id);
      return { result: readAnnouncement(row), changed: true };
    }),
  addPublishNudge: (row) =>
    mutate((db) => {
      if (db.publishNudges.some((n) => n.kind === row.kind && n.itemId === row.itemId && n.date === row.date)) return { result: false, changed: false };
      db.publishNudges.push({ ...row });
      return { result: true, changed: true };
    }),
  listPublishNudges: (sinceDate) => query((db) => db.publishNudges.filter((n) => n.date >= sinceDate).map((n) => ({ ...n })).sort((a, b) => a.at.localeCompare(b.at))),
  addAudit: (row) =>
    mutate((db) => {
      db.audit.push({ ...row });
      return { result: undefined, changed: true };
    }),
  listAudit: (since, limit) => query((db) => db.audit.filter((r) => r.at >= since).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)).slice(0, limit).map((r) => ({ ...r }))),
  setPicture: (email, pic) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (!row) return { result: { ok: false as boolean, previous: null as string | null }, changed: false };
      const previous = row.pic ?? null;
      row.pic = pic;
      return { result: { ok: true as boolean, previous }, changed: true };
    }),
  addPhoto: (row, data) => mutate((db) => { db.photos.push({ ...row, data }); return { result: undefined, changed: true }; }),
  getPhoto: (id) => query((db) => { const f = db.photos.find((x) => x.id === id); if (!f) return null; const { data, ...row } = f; return { row, data }; }),
  deletePhoto: (id) =>
    mutate((db) => {
      const f = db.photos.find((x) => x.id === id);
      if (!f) return { result: null, changed: false };
      db.photos = db.photos.filter((x) => x.id !== id);
      const { data: _data, ...row } = f;
      return { result: row, changed: true };
    }),
  setSayHi: (email, on) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.sayHi = on;
      return { result: !!row, changed: !!row };
    }),
  addHi: (row, limit) =>
    mutate((db) => {
      const today = db.hi.filter((h) => h.date === row.date && h.from === row.from);
      if (today.length >= limit) return { result: null, changed: false };
      db.hi.push(row);
      return { result: row, changed: true };
    }),
  listHiFrom: (date, from) => query((db) => db.hi.filter((h) => h.date === date && h.from === from).sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
  listHiTo: (date, to) => query((db) => db.hi.filter((h) => h.date === date && h.to === to).sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
  setHiReply: (id, to, reply) =>
    mutate((db) => {
      const row = db.hi.find((h) => h.id === id && h.to === to && ["chai", "lunch", "walk"].includes(h.kind) && h.reply === null);
      if (row) { row.reply = reply; row.repliedAt = new Date().toISOString(); }
      return { result: !!row, changed: !!row };
    }),
  setStepsLeague: (email, on) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.stepsLeague = on;
      return { result: !!row, changed: !!row };
    }),
  addNudge: (date, from, to) =>
    mutate((db) => {
      if (db.nudges.some((n) => n.date === date && n.from === from && n.to === to)) return { result: false, changed: false };
      db.nudges.push({ date, from, to });
      return { result: true, changed: true };
    }),
  listNudgesFrom: (date, from) => query((db) => db.nudges.filter((n) => n.date === date && n.from === from).map((n) => n.to)),
  addCheckinNudges: (rows) =>
    mutate((db) => {
      const added: CheckinNudgeRow[] = [];
      for (const row of rows) {
        if (db.checkinNudges.some((n) => n.date === row.date && n.email === row.email)) continue;
        db.checkinNudges.push(row);
        added.push(row);
      }
      return { result: added, changed: added.length > 0 };
    }),
  listCheckinNudges: (date) =>
    query((db) => db.checkinNudges.filter((n) => n.date === date).sort((a, b) => a.email.localeCompare(b.email))),
  setSnooze: (row, now) =>
    mutate((db) => {
      db.snoozes = db.snoozes.filter((z) => z.email !== row.email || (z.itemId !== row.itemId && z.until > now));
      db.snoozes.push({ ...row });
      return { result: undefined, changed: true };
    }),
  clearSnooze: (email, itemId) =>
    mutate((db) => {
      const before = db.snoozes.length;
      db.snoozes = db.snoozes.filter((z) => z.email !== email || z.itemId !== itemId);
      return { result: undefined, changed: db.snoozes.length !== before };
    }),
  listSnoozes: (email, now) =>
    query((db) => db.snoozes.filter((z) => z.email === email && z.until > now).map((z) => ({ ...z })).sort((a, b) => a.itemId.localeCompare(b.itemId))),
  setFeedSeenAt: (email, at) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (!row || (row.feedSeenAt && row.feedSeenAt >= at)) return { result: undefined, changed: false };
      row.feedSeenAt = at;
      return { result: undefined, changed: true };
    }),

  upsertEmployee: (row) =>
    mutate((db) => {
      const existing = db.employees.find((e) => e.email === row.email);
      if (existing) {
        existing.name = row.name;
        existing.picture = row.picture;
        existing.lastSeenAt = row.lastSeenAt;
        return { result: readEmployee(existing), changed: true };
      }
      db.employees.unshift(row);
      return { result: readEmployee(row), changed: true };
    }),
  getEmployee: (email) =>
    query((db) => {
      const e = db.employees.find((e) => e.email === email);
      return e ? readEmployee(e) : null;
    }),
  setRole: (email, role) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.role = role;
      return { result: !!row, changed: !!row };
    }),
  setLeftOn: (email, leftOn) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.leftOn = leftOn;
      return { result: !!row, changed: !!row };
    }),
  getCalendarToken: (email) => query((db) => db.calendarTokens.find((t) => t.email === email) ?? null),
  saveCalendarToken: (row) =>
    mutate((db) => {
      db.calendarTokens = [...db.calendarTokens.filter((t) => t.email !== row.email), row];
      return { result: undefined, changed: true };
    }),
  deleteCalendarToken: (email) =>
    mutate((db) => {
      const before = db.calendarTokens.length;
      db.calendarTokens = db.calendarTokens.filter((t) => t.email !== email);
      return { result: db.calendarTokens.length < before, changed: db.calendarTokens.length < before };
    }),
  listCalendarTokens: () => query((db) => [...db.calendarTokens].sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
  getEventInvite: (eventId) => query((db) => db.eventInvites.find((r) => r.eventId === eventId) ?? null),
  setEventInvite: (row) =>
    mutate((db) => {
      db.eventInvites = [...db.eventInvites.filter((r) => r.eventId !== row.eventId), row];
      return { result: undefined, changed: true };
    }),
  deleteEventInvite: (eventId) =>
    mutate((db) => {
      const before = db.eventInvites.length;
      db.eventInvites = db.eventInvites.filter((r) => r.eventId !== eventId);
      return { result: db.eventInvites.length < before, changed: db.eventInvites.length < before };
    }),
  listEventInvites: () => query((db) => [...db.eventInvites]),
  setJoinedOn: (email, joinedOn) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.joinedOn = joinedOn;
      return { result: !!row, changed: !!row };
    }),
  setStepsOffset: (email, days) =>
    mutate((db) => {
      const row = db.employees.find((e) => e.email === email);
      if (row) row.stepsOffset = days;
      return { result: !!row, changed: !!row };
    }),
  setSteps: (row) =>
    mutate((db) => {
      const existing = db.steps.find((s) => s.email === row.email && s.date === row.date);
      if (existing) {
        existing.hit = row.hit;
        existing.steps = row.steps;
        return { result: existing, changed: true };
      }
      db.steps.unshift(row);
      return { result: row, changed: true };
    }),
  addSteps: (email, date, add) =>
    mutate((db) => {
      const existing = db.steps.find((s) => s.email === email && s.date === date);
      const total = Math.min(200_000, (existing?.steps ?? 0) + add);
      const hit = (existing?.hit ?? false) || total >= STEP_GOAL;
      if (existing) { existing.steps = total; existing.hit = hit; }
      else db.steps.unshift({ id: crypto.randomUUID(), email, date, hit, steps: total, createdAt: new Date().toISOString() });
      return { result: { steps: total, hit }, changed: true };
    }),
  listSteps: () =>
    query((db) => db.steps.slice().sort((a, b) => b.date.localeCompare(a.date))),
  listStepsByEmail: (email, limit) =>
    query((db) =>
      db.steps
        .filter((s) => s.email === email)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, limit),
    ),
  setLeaveBalance: (row) =>
    mutate((db) => {
      const existing = db.leaveBalances.find((b) => b.email === row.email && b.year === row.year);
      if (existing) {
        Object.assign(existing, row);
        return { result: existing, changed: true };
      }
      db.leaveBalances.unshift(row);
      return { result: row, changed: true };
    }),
  listLeaveBalances: (year) => query((db) => db.leaveBalances.filter((b) => b.year === year)),
  savePushSubscription: (row) =>
    mutate((db) => {
      const existing = db.pushSubscriptions.find((s) => s.endpoint === row.endpoint);
      if (existing) {
        Object.assign(existing, row);
        return { result: existing, changed: true };
      }
      db.pushSubscriptions.unshift(row);
      return { result: row, changed: true };
    }),
  deletePushSubscription: (endpoint) =>
    mutate((db) => {
      const before = db.pushSubscriptions.length;
      db.pushSubscriptions = db.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
      return { result: db.pushSubscriptions.length < before, changed: db.pushSubscriptions.length < before };
    }),
  revokePushSession: (ref) => mutate(db => { const before = db.pushSubscriptions.length; db.pushSubscriptions = db.pushSubscriptions.filter(s => s.sessionRef !== ref); return { result: undefined, changed: before !== db.pushSubscriptions.length }; }),
  listPushSubscriptions: (email) =>
    query((db) => (email ? db.pushSubscriptions.filter((s) => s.email === email) : db.pushSubscriptions)),
  listEmployees: () =>
    query((db) =>
      db.employees
        .map(readEmployee)
        .sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email)),
    ),

  addAway: (row) =>
    mutate((db) => {
      db.away.unshift(row);
      return { result: row, changed: true };
    }),
  getAway: (id) => query(db => db.away.find(r => r.id === id) ?? null),
  listPendingAway: () => query(db => db.away.filter(r => r.status === "pending").sort(newestFirst)),
  setAwayStatus: (id, status, decidedBy, decidedAt, expected, note) =>
    mutate((db) => {
      const row = db.away.find((r) => r.id === id && r.status === expected);
      if (row) {
        row.status = status;
        row.decidedBy = decidedBy;
        row.decidedAt = decidedAt;
        if (note !== undefined) row.decisionNote = note;
      }
      return { result: !!row, changed: !!row };
    }),
  listAway: (limit) => query((db) => db.away.sort(newestFirst).slice(0, limit)),
  listAwayByRef: (ref, limit) =>
    query((db) =>
      db.away
        .filter((r) => r.submitterRef === ref)
        .sort(newestFirst)
        .slice(0, limit),
    ),
  listAwayByEmail: (email, limit) =>
    query((db) =>
      db.away
        .filter((r) => r.email === email)
        .sort(newestFirst)
        .slice(0, limit),
    ),

  addEvent: (row) =>
    mutate((db) => {
      db.events.unshift(row);
      return { result: row, changed: true };
    }),
  getEvent: (rid) => query((db) => db.events.find((e) => e.id === rid) ?? null),
  updateEvent: (rid, expected, patch, updatedAt) => mutate(db => {
    const row=db.events.find(e=>e.id===rid);
    if(!row || (row.updatedAt??row.createdAt)!==expected) return {result:null,changed:false};
    Object.assign(row,{title:patch.title,body:patch.body,category:patch.category,startsAt:patch.startsAt,endsAt:patch.endsAt??null,location:patch.location,...(patch.cancelledAt?{cancelledAt:patch.cancelledAt}:{}),updatedAt}); return {result:row,changed:true};
  }),
  deleteEvent: (rid, expected) =>
    mutate((db) => {
      const row=db.events.find(e=>e.id===rid);
      if(expected && (!row || (row.updatedAt??row.createdAt)!==expected))return {result:false,changed:false};
      const before = db.events.length;
      db.events = db.events.filter((e) => e.id !== rid);
      const found = db.events.length !== before;
      if (found) db.rsvps = db.rsvps.filter((r) => r.eventId !== rid);
      return { result: found, changed: found };
    }),
  listEvents: (fromIso, limit) =>
    query((db) =>
      db.events
        .filter((e) => e.startsAt >= fromIso)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .slice(0, limit),
    ),
  setRsvp: (eventId, ref, email, going) =>
    mutate((db) => {
      const event=db.events.find(e=>e.id===eventId);
      if(!event||event.cancelledAt)return {result:false,changed:false};
      // One answer per person: drop this person's answers from other devices.
      if (email) db.rsvps = db.rsvps.filter(r => r.eventId !== eventId || r.email !== email || r.submitterRef === ref);
      if (going === null) {
        db.rsvps = db.rsvps.filter((r) => !(r.eventId === eventId && r.submitterRef === ref));
      } else {
        const existing = db.rsvps.find((r) => r.eventId === eventId && r.submitterRef === ref);
        if (existing) Object.assign(existing, { email, going });
        else db.rsvps.push({ eventId, submitterRef: ref, email, going, createdAt: new Date().toISOString() });
      }
      return { result: true, changed: true };
    }),
  listRsvps: (eventId) => jsonStore.listRsvpsFor([eventId]),
  listRsvpsFor: (eventIds) =>
    query((db) =>
      db.rsvps
        .filter((r) => eventIds.includes(r.eventId))
        .map((r) => ({ ...r, going: r.going !== false }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.submitterRef.localeCompare(b.submitterRef)),
    ),
  rsvpCounts: (eventIds) =>
    query((db) => {
      const counts: Record<string, number> = {};
      const seen = new Set<string>();
      for (const r of db.rsvps) {
        if (r.going === false) continue;
        const identity = `${r.eventId}:${r.email ?? r.submitterRef}`;
        if (eventIds.includes(r.eventId) && !seen.has(identity)) { counts[r.eventId] = (counts[r.eventId] ?? 0) + 1; seen.add(identity); }
      }
      return counts;
    }),
  myRsvpEventIds: (ref, email) => query((db) => [...new Set(db.rsvps.filter((r) => r.going !== false && (r.submitterRef === ref || (!!email && r.email === email))).map((r) => r.eventId))]),
};
