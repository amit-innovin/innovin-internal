import { Pool } from "pg";
import { pgConfig } from "./pgconfig";
import { SNACK_ORDER_KEY } from "./snacks-rules";
import type { SnackOrder } from "./types";
import { STEP_GOAL } from "./steps";
import type {
  NoticeFilter,
  NoticePatch,
  NoticeRow,
  NoticeReaction,
  AnnouncementRow,
  AttendanceRow,
  AwayRow,
  AwayStatus,
  EmployeeRow,
  EventRow,
  GrievanceRow,
  GrievanceStatus,
  LeaveBalanceRow,
  PushSubscriptionRow,
  StepsRow,
  Role,
  Store,
  UsageEventRow,
  WifiCheckRow,
  WifiRow,
  WorkspaceProfile,
  AttendanceChangeRow,
  ClosedDayRow,
  ClaimFileRow,
  PhotoRow,
  ClaimPatch,
  ClaimRow,
  FixRequestRow,
  FixStatus,
  ClaimStatus,
  DeviceFileRow,
  DeviceLogRow,
  DevicePatch,
  DeviceRow,
  CalendarTokenRow,
  EventInviteRow,
  HiRow,
  TeaRound,
  PlanOverrideRow,
  SnackItem,
  SnackPatch,
  BookRow,
  CheckinNudgeRow, SnoozeRow, PublishNudgeRow, AuditRow,
  ReadingRow,
} from "./types";

// Postgres persistence — used when DATABASE_URL is set (Neon, Supabase, Vercel Postgres).
export const SCHEMA = `

CREATE TABLE IF NOT EXISTS notices (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS notice_reactions (
  notice_id text NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  email text NOT NULL,
  emoji text NOT NULL,
  PRIMARY KEY (notice_id, email, emoji)
);
CREATE TABLE IF NOT EXISTS workspace_profiles (
  email text PRIMARY KEY,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE IF NOT EXISTS attendance (
  id text PRIMARY KEY,
  email text NOT NULL,
  date text NOT NULL,
  check_in_at timestamptz NOT NULL,
  check_out_at timestamptz,
  lat double precision,
  lng double precision,
  accuracy_m real,
  UNIQUE (email, date)
);
CREATE TABLE IF NOT EXISTS grievances (
  id text PRIMARY KEY,
  body text NOT NULL,
  display_name text,
  image text,
  urgent boolean NOT NULL DEFAULT false,
  submitter_ref text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS wifi (
  id text PRIMARY KEY,
  quality text NOT NULL,
  note text NOT NULL DEFAULT '',
  down_mbps real,
  up_mbps real,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS usage_events (
  id text PRIMARY KEY, at timestamptz NOT NULL, actor text NOT NULL, name text NOT NULL,
  route text NOT NULL, props jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS announcements (
  id text PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  tag text NOT NULL DEFAULT 'Office',
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS employees (
  email text PRIMARY KEY,
  name text NOT NULL DEFAULT '',
  picture text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS away (
  id text PRIMARY KEY,
  email text NOT NULL,
  type text NOT NULL,
  start_date text NOT NULL,
  end_date text NOT NULL,
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  submitter_ref text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id text PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  category text NOT NULL,
  starts_at timestamptz NOT NULL,
  location text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  submitter_ref text NOT NULL,
  email text,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (event_id, submitter_ref)
);
-- Migrations for databases created before sessions/images existed:
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS image text;
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS urgent boolean NOT NULL DEFAULT false;
-- Scrub device-linked refs written before hard anonymity: the DB must not be joinable
-- against away to de-anonymize a submission.
UPDATE grievances SET submitter_ref = 'anon' WHERE submitter_ref <> 'anon';
-- Leave balances copied from Zoho People (the system of record) by an admin. One row per
-- person per leave year; as_of is what makes app-side requests countable on top.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint text PRIMARY KEY,
  p256dh text NOT NULL,
  auth text NOT NULL,
  email text,
  created_at timestamptz NOT NULL
);
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS session_ref text;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS session_expires_at timestamptz;
CREATE INDEX IF NOT EXISTS push_email_idx ON push_subscriptions (email);
-- 10K steps challenge: one row per person per day, today is the only writable day.
CREATE TABLE IF NOT EXISTS steps (
  id text PRIMARY KEY,
  email text NOT NULL,
  date text NOT NULL,
  hit boolean NOT NULL DEFAULT false,
  steps int,
  created_at timestamptz NOT NULL,
  UNIQUE (email, date)
);
-- Days banked in the old spreadsheet before the app took over.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS steps_offset int NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS leave_balances (
  email text NOT NULL,
  year int NOT NULL,
  cl real,
  sl real,
  el real,
  fl real,
  as_of timestamptz NOT NULL,
  updated_by text,
  PRIMARY KEY (email, year)
);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';
UPDATE employees SET role = 'admin' WHERE role = 'owner';
ALTER TABLE employees ADD COLUMN IF NOT EXISTS joined_on text;
ALTER TABLE away ADD COLUMN IF NOT EXISTS decided_by text;
ALTER TABLE away ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE away ADD COLUMN IF NOT EXISTS decision_note text NOT NULL DEFAULT '';
-- Leave types arrived with the policy engine; rows written before it have no bucket and are
-- left NULL rather than guessed at, so they simply don't count against a balance.
ALTER TABLE away ADD COLUMN IF NOT EXISTS leave_type text;
ALTER TABLE away ADD COLUMN IF NOT EXISTS half_day boolean NOT NULL DEFAULT false;
ALTER TABLE away ADD COLUMN IF NOT EXISTS days real NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='attendance' AND column_name='declared_mode') THEN
    ALTER TABLE attendance ADD COLUMN declared_mode text;
    UPDATE attendance a SET declared_mode=p.data->>'mode' FROM workspace_profiles p
      WHERE a.email=p.email AND a.date=p.data->>'presenceDate' AND p.data->>'mode' IN ('office','remote');
  END IF;
END $$;
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE leave_balances ADD COLUMN IF NOT EXISTS reconciled_request_ids jsonb;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS lng double precision;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS accuracy_m real;
CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance (date);
CREATE INDEX IF NOT EXISTS grievances_created_idx ON grievances (created_at DESC);
CREATE INDEX IF NOT EXISTS grievances_submitter_idx ON grievances (submitter_ref, created_at DESC);
CREATE INDEX IF NOT EXISTS wifi_created_idx ON wifi (created_at DESC);
CREATE INDEX IF NOT EXISTS usage_events_at_idx ON usage_events (at);
CREATE INDEX IF NOT EXISTS announcements_created_idx ON announcements (created_at DESC);
CREATE INDEX IF NOT EXISTS away_created_idx ON away (created_at DESC);
CREATE INDEX IF NOT EXISTS away_submitter_idx ON away (submitter_ref, created_at DESC);
CREATE INDEX IF NOT EXISTS steps_date_idx ON steps (date);
-- One-tap attendance: how the day was marked, each person's regular office days, and a log
-- of days changed after the fact.
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS office_days jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS office_exempt boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS attendance_changes (
  id text PRIMARY KEY,
  email text NOT NULL,
  date text NOT NULL,
  from_mode text,
  to_mode text,
  changed_by text NOT NULL,
  kind text NOT NULL,
  at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS attendance_changes_email_idx ON attendance_changes (email, at DESC);
-- Days: one date added to or removed from someone's usual office days, and admin-set closures.
CREATE TABLE IF NOT EXISTS plan_overrides (
  email text NOT NULL,
  date text NOT NULL,
  planned boolean NOT NULL,
  PRIMARY KEY (email, date)
);
CREATE INDEX IF NOT EXISTS plan_overrides_date_idx ON plan_overrides (date);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS feed_seen_at timestamptz;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS steps_league boolean NOT NULL DEFAULT false;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS say_hi boolean NOT NULL DEFAULT false;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS left_on text;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS pic text;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS author_email text;
CREATE TABLE IF NOT EXISTS photos (
  id text PRIMARY KEY,
  email text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  storage text NOT NULL,
  key text NOT NULL DEFAULT '',
  data text,
  created_at timestamptz NOT NULL
);
-- Google Calendar: each admin's sealed refresh token, and the invite behind each app event.
CREATE TABLE IF NOT EXISTS calendar_tokens (
  email text PRIMARY KEY,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  tag text NOT NULL,
  kid text NOT NULL,
  scope text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS event_invites (
  event_id text PRIMARY KEY,
  owner text NOT NULL,
  google_id text NOT NULL,
  generation integer NOT NULL,
  state text NOT NULL,
  error text,
  updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS hi_messages (
  id text PRIMARY KEY,
  date text NOT NULL,
  from_email text NOT NULL,
  to_email text NOT NULL,
  kind text NOT NULL,
  at_time text,
  reply text,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS hi_messages_to_idx ON hi_messages (to_email, date);
ALTER TABLE hi_messages ADD COLUMN IF NOT EXISTS replied_at timestamptz;
CREATE INDEX IF NOT EXISTS hi_messages_from_idx ON hi_messages (from_email, date);
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS area text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS issue text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS delay_ms real;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS ack_at timestamptz;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS ack_by text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS fixed_at timestamptz;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS fixed_by text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS fix_note text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS follow_up text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS follow_up_at timestamptz;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS follow_up_by text;
CREATE INDEX IF NOT EXISTS wifi_email_idx ON wifi (email, created_at DESC);
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS reply text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS reply_note text;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS reply_at timestamptz;
ALTER TABLE wifi ADD COLUMN IF NOT EXISTS reopened_at timestamptz;
CREATE TABLE IF NOT EXISTS wifi_checks (
  id text PRIMARY KEY,
  email text NOT NULL,
  created_at timestamptz NOT NULL,
  down_mbps real NOT NULL,
  up_mbps real,
  delay_ms real,
  area text,
  report_id text
);
CREATE INDEX IF NOT EXISTS wifi_checks_created_idx ON wifi_checks (created_at DESC);
CREATE INDEX IF NOT EXISTS wifi_checks_email_idx ON wifi_checks (email, created_at DESC);
CREATE TABLE IF NOT EXISTS nudges (
  date text NOT NULL,
  from_email text NOT NULL,
  to_email text NOT NULL,
  PRIMARY KEY (date, from_email, to_email)
);
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS important boolean NOT NULL DEFAULT false;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS author_name text;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS pinned_until text;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS edited_at timestamptz;
CREATE TABLE IF NOT EXISTS announcement_acks (
  announcement_id text NOT NULL,
  email text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (announcement_id, email)
);
CREATE TABLE IF NOT EXISTS tea_answers (
  date text NOT NULL,
  round text NOT NULL,
  email text NOT NULL,
  going boolean NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (date, round, email)
);
CREATE TABLE IF NOT EXISTS snack_picks (
  date text NOT NULL,
  voter_ref text NOT NULL,
  item_id text NOT NULL,
  PRIMARY KEY (date, voter_ref)
);
CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS topic text;
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS reply text;
CREATE TABLE IF NOT EXISTS notice_reports (
  notice_id text NOT NULL,
  reporter_ref text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (notice_id, reporter_ref)
);
CREATE TABLE IF NOT EXISTS closed_days (
  date text PRIMARY KEY,
  reason text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  id text PRIMARY KEY,
  kind text NOT NULL,
  name text NOT NULL,
  model text NOT NULL DEFAULT '',
  serial text NOT NULL DEFAULT '',
  team text NOT NULL DEFAULT '',
  owner_email text,
  owner_accepted boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ok',
  note text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS device_log (
  id text PRIMARY KEY,
  device_id text NOT NULL,
  email text NOT NULL,
  action text NOT NULL,
  note text NOT NULL DEFAULT '',
  at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS device_log_device_idx ON device_log (device_id, at DESC);
CREATE TABLE IF NOT EXISTS device_files (
  id text PRIMARY KEY,
  device_id text NOT NULL,
  log_id text NOT NULL,
  name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  storage text NOT NULL,
  key text NOT NULL DEFAULT '',
  data text,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS device_files_device_idx ON device_files (device_id, log_id);
CREATE TABLE IF NOT EXISTS fix_requests (
  id text PRIMARY KEY,
  email text NOT NULL,
  date text NOT NULL,
  from_mode text,
  to_mode text NOT NULL,
  reason text NOT NULL,
  status text NOT NULL,
  note text NOT NULL DEFAULT '',
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS fix_requests_pending_idx ON fix_requests (lower(email), date) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS fix_requests_email_idx ON fix_requests (lower(email), created_at DESC);
CREATE TABLE IF NOT EXISTS claims (
  id text PRIMARY KEY,
  email text NOT NULL,
  category text NOT NULL,
  purpose text NOT NULL,
  amount_paise bigint NOT NULL,
  spent_at timestamptz NOT NULL,
  status text NOT NULL,
  decided_by text,
  decided_at timestamptz,
  reason text NOT NULL DEFAULT '',
  paid_by text,
  paid_at timestamptz,
  paid_ref text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS claims_email_idx ON claims (lower(email), created_at DESC);
CREATE TABLE IF NOT EXISTS claim_files (
  id text PRIMARY KEY,
  claim_id text NOT NULL,
  kind text NOT NULL,
  name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  storage text NOT NULL,
  key text NOT NULL DEFAULT '',
  data text,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS claim_files_claim_idx ON claim_files (claim_id);
-- The rebuilt member app: poll votes, the daily tea round, the snack shelf, the reading list
-- and birthdays (day and month only).
CREATE TABLE IF NOT EXISTS poll_votes (
  notice_id text NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  email text NOT NULL,
  option int NOT NULL,
  PRIMARY KEY (notice_id, email)
);
CREATE TABLE IF NOT EXISTS tea_rounds (
  date text NOT NULL,
  email text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (date, email)
);
CREATE TABLE IF NOT EXISTS snack_items (
  id text PRIMARY KEY,
  name text NOT NULL,
  note text NOT NULL DEFAULT '',
  status text NOT NULL,
  ordered_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS snack_votes (
  item_id text NOT NULL REFERENCES snack_items(id) ON DELETE CASCADE,
  voter_ref text NOT NULL,
  PRIMARY KEY (item_id, voter_ref)
);
-- The snack menu: price (whole rupees), section, veg, a fallback emoji, a group-deal minimum, and
-- a day it's switched off; a group-deal pick's backup.
ALTER TABLE snack_items ADD COLUMN IF NOT EXISTS price int;
ALTER TABLE snack_items ADD COLUMN IF NOT EXISTS section text;
ALTER TABLE snack_items ADD COLUMN IF NOT EXISTS veg boolean NOT NULL DEFAULT true;
ALTER TABLE snack_items ADD COLUMN IF NOT EXISTS emoji text;
ALTER TABLE snack_items ADD COLUMN IF NOT EXISTS min_qty int;
ALTER TABLE snack_items ADD COLUMN IF NOT EXISTS off_on text;
ALTER TABLE snack_items ADD COLUMN IF NOT EXISTS photo jsonb;
ALTER TABLE snack_picks ADD COLUMN IF NOT EXISTS backup_id text;
CREATE TABLE IF NOT EXISTS books (
  id text PRIMARY KEY,
  title text NOT NULL,
  author text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS readings (
  email text NOT NULL,
  book_id text NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  status text NOT NULL,
  page int NOT NULL DEFAULT 0,
  pages int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (email, book_id)
);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS birthday text;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS show_birthday boolean NOT NULL DEFAULT false;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS hide_birthday boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE events ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE events ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE event_rsvps ADD COLUMN IF NOT EXISTS going boolean NOT NULL DEFAULT true;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS checked_out boolean NOT NULL DEFAULT false;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS office_at timestamptz;
CREATE TABLE IF NOT EXISTS checkin_nudges (
  date text NOT NULL,
  email text NOT NULL,
  nudged_by text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (date, email)
);
CREATE TABLE IF NOT EXISTS snoozes (
  email text NOT NULL,
  item_id text NOT NULL,
  until timestamptz NOT NULL,
  PRIMARY KEY (email, item_id)
);
CREATE TABLE IF NOT EXISTS publish_nudges (
  kind text NOT NULL,
  item_id text NOT NULL,
  date text NOT NULL,
  by_email text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (kind, item_id, date)
);
CREATE TABLE IF NOT EXISTS audit_log (
  id text PRIMARY KEY,
  at timestamptz NOT NULL,
  by_email text NOT NULL,
  kind text NOT NULL,
  about_email text,
  what text NOT NULL,
  from_value text NOT NULL DEFAULT '',
  to_value text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  link text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);
CREATE INDEX IF NOT EXISTS events_starts_idx ON events (starts_at);
CREATE INDEX IF NOT EXISTS event_rsvps_ref_idx ON event_rsvps (submitter_ref);`;

// Arbitrary constant key for the schema-init advisory lock.
const SCHEMA_LOCK = 727_071_704;

/* eslint-disable @typescript-eslint/no-explicit-any */
const attendance = (r: any): AttendanceRow => ({
  id: r.id,
  email: r.email,
  date: r.date,
  checkInAt: r.check_in_at?.toISOString?.() ?? r.check_in_at,
  checkOutAt: r.check_out_at ? r.check_out_at.toISOString?.() ?? r.check_out_at : null,
  checkedOut: Boolean(r.checked_out || r.check_out_at),
  officeAt: r.office_at ? r.office_at.toISOString?.() ?? r.office_at : null,
  lat: r.lat ?? null,
  lng: r.lng ?? null,
  declaredMode: r.declared_mode ?? null,
  accuracyM: r.accuracy_m ?? null,
  source: r.source ?? null,
});
const snack = (r: any): SnackItem => ({
  id: r.id,
  name: r.name,
  note: r.note ?? "",
  status: r.status,
  orderedAt: r.ordered_at ? r.ordered_at.toISOString?.() ?? r.ordered_at : null,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
  price: r.price ?? null,
  section: r.section ?? null,
  veg: r.veg ?? true,
  emoji: r.emoji ?? null,
  minQty: r.min_qty ?? null,
  offOn: r.off_on ?? null,
  photo: r.photo ?? null,
});
// SnackPatch field → snack_items column, for updateSnack.
const SNACK_COLUMNS = { name: "name", note: "note", price: "price", section: "section", veg: "veg", emoji: "emoji", minQty: "min_qty", offOn: "off_on", photo: "photo" } as const;
const hiRow = (r: any): HiRow => ({ id: r.id, date: r.date, from: r.from_email, to: r.to_email, kind: r.kind, atTime: r.at_time ?? null, reply: r.reply ?? null, createdAt: r.created_at?.toISOString?.() ?? r.created_at, repliedAt: r.replied_at ? r.replied_at.toISOString?.() ?? r.replied_at : null });
const planOverride = (r: any): PlanOverrideRow => ({ email: r.email, date: r.date, planned: r.planned });
const isoOf = (v: any): string => v?.toISOString?.() ?? v;
const deviceRow = (r: any): DeviceRow => ({ id: r.id, kind: r.kind, name: r.name, model: r.model, serial: r.serial, team: r.team, ownerEmail: r.owner_email, ownerAccepted: r.owner_accepted, status: r.status, note: r.note, createdBy: r.created_by, createdAt: isoOf(r.created_at), updatedAt: isoOf(r.updated_at) });
const deviceLogRow = (r: any): DeviceLogRow => ({ id: r.id, deviceId: r.device_id, email: r.email, action: r.action, note: r.note, at: isoOf(r.at) });
const deviceFileRow = (r: any): DeviceFileRow => ({ id: r.id, deviceId: r.device_id, logId: r.log_id, name: r.name, mime: r.mime, size: r.size, storage: r.storage, key: r.key, createdAt: isoOf(r.created_at) });
const claimRow = (r: any): ClaimRow => ({ id: r.id, email: r.email, category: r.category, purpose: r.purpose, amountPaise: Number(r.amount_paise), spentAt: isoOf(r.spent_at), status: r.status, decidedBy: r.decided_by, decidedAt: r.decided_at ? isoOf(r.decided_at) : null, reason: r.reason, paidBy: r.paid_by, paidAt: r.paid_at ? isoOf(r.paid_at) : null, paidRef: r.paid_ref, createdAt: isoOf(r.created_at), updatedAt: isoOf(r.updated_at) });
const photo = (r: any): PhotoRow => ({ id: r.id, email: r.email, mime: r.mime, size: r.size, storage: r.storage, key: r.key, createdAt: isoOf(r.created_at) });
const fixRow = (r: any): FixRequestRow => ({ id: r.id, email: r.email, date: r.date, from: r.from_mode, to: r.to_mode, reason: r.reason, status: r.status, note: r.note, decidedBy: r.decided_by, decidedAt: r.decided_at ? isoOf(r.decided_at) : null, createdAt: isoOf(r.created_at) });
const claimFileRow = (r: any): ClaimFileRow => ({ id: r.id, claimId: r.claim_id, kind: r.kind, name: r.name, mime: r.mime, size: r.size, storage: r.storage, key: r.key, createdAt: isoOf(r.created_at) });
const CLAIM_COLUMNS: Record<keyof ClaimPatch, string> = { status: "status", decidedBy: "decided_by", decidedAt: "decided_at", reason: "reason", paidBy: "paid_by", paidAt: "paid_at", paidRef: "paid_ref" };
const DEVICE_COLUMNS: Record<keyof DevicePatch, string> = { name: "name", model: "model", serial: "serial", team: "team", ownerEmail: "owner_email", ownerAccepted: "owner_accepted", status: "status", note: "note" };
const closedDay = (r: any): ClosedDayRow => ({ date: r.date, reason: r.reason, createdBy: r.created_by, createdAt: r.created_at?.toISOString?.() ?? r.created_at });
const attendanceChange = (r: any): AttendanceChangeRow => ({
  id: r.id,
  email: r.email,
  date: r.date,
  from: r.from_mode ?? null,
  to: r.to_mode ?? null,
  by: r.changed_by,
  kind: r.kind,
  at: r.at?.toISOString?.() ?? r.at,
});
const checkinNudge = (r: any): CheckinNudgeRow => ({
  date: r.date,
  email: r.email,
  by: r.nudged_by,
  at: r.at?.toISOString?.() ?? r.at,
});
const grievance = (r: any): GrievanceRow => ({
  id: r.id,
  body: r.body,
  displayName: r.display_name,
  image: r.image ?? null,
  urgent: r.urgent === true,
  submitterRef: r.submitter_ref,
  status: r.status,
  updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at ?? r.created_at?.toISOString?.() ?? r.created_at,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
  topic: r.topic ?? null,
  reply: r.reply ?? null,
});
const wifi = (r: any): WifiRow => ({
  id: r.id,
  quality: r.quality,
  note: r.note,
  downMbps: r.down_mbps,
  upMbps: r.up_mbps,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
  area: r.area ?? null,
  email: r.email ?? null,
  issue: r.issue ?? null,
  delayMs: r.delay_ms ?? null,
  status: r.status ?? null,
  ackAt: r.ack_at?.toISOString?.() ?? r.ack_at ?? null,
  ackBy: r.ack_by ?? null,
  fixedAt: r.fixed_at?.toISOString?.() ?? r.fixed_at ?? null,
  fixedBy: r.fixed_by ?? null,
  fixNote: r.fix_note ?? null,
  followUp: r.follow_up ?? null,
  followUpAt: r.follow_up_at?.toISOString?.() ?? r.follow_up_at ?? null,
  followUpBy: r.follow_up_by ?? null,
  reply: r.reply ?? null,
  replyNote: r.reply_note ?? null,
  replyAt: r.reply_at?.toISOString?.() ?? r.reply_at ?? null,
  reopenedAt: r.reopened_at?.toISOString?.() ?? r.reopened_at ?? null,
});
const wifiCheck = (r: any): WifiCheckRow => ({
  id: r.id,
  email: r.email,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
  downMbps: r.down_mbps,
  upMbps: r.up_mbps ?? null,
  delayMs: r.delay_ms ?? null,
  area: r.area ?? null,
  reportId: r.report_id ?? null,
});
const usageEvent = (r: any): UsageEventRow => ({
  id: r.id,
  at: r.at?.toISOString?.() ?? r.at,
  actor: r.actor,
  name: r.name,
  route: r.route,
  props: r.props ?? {},
});
const announcement = (r: any): AnnouncementRow => ({
  id: r.id,
  title: r.title,
  body: r.body,
  tag: r.tag,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
  important: r.important ?? false,
  authorName: r.author_name ?? null,
  authorEmail: r.author_email ?? null,
  pinnedUntil: r.pinned_until ?? null,
  editedAt: r.edited_at ? (r.edited_at.toISOString?.() ?? r.edited_at) : null,
});
// "owner" is the retired top role; such rows are admins now.
const roleOf = (role: unknown): Role => (role === "admin" || role === "owner" ? "admin" : "member");
const iso = (v: any) => v?.toISOString?.() ?? v;
const calendarToken = (r: any): CalendarTokenRow => ({ email: r.email, ciphertext: r.ciphertext, iv: r.iv, tag: r.tag, kid: r.kid, scope: r.scope, createdAt: iso(r.created_at) });
const eventInvite = (r: any): EventInviteRow => ({ eventId: r.event_id, owner: r.owner, googleId: r.google_id, generation: r.generation, state: r.state, error: r.error ?? null, updatedAt: iso(r.updated_at) });
const employee = (r: any): EmployeeRow => ({
  email: r.email,
  name: r.name,
  picture: r.picture,
  role: roleOf(r.role),
  joinedOn: r.joined_on ?? null,
  stepsOffset: r.steps_offset ?? 0,
  officeDays: Array.isArray(r.office_days) ? r.office_days : [],
  officeExempt: r.office_exempt ?? false,
  birthday: r.birthday ?? null,
  hideBirthday: r.hide_birthday ?? false,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
  lastSeenAt: r.last_seen_at?.toISOString?.() ?? r.last_seen_at,
  feedSeenAt: r.feed_seen_at ? r.feed_seen_at.toISOString?.() ?? r.feed_seen_at : null,
  stepsLeague: r.steps_league ?? false,
  sayHi: r.say_hi ?? false,
  leftOn: r.left_on ?? null,
  pic: r.pic ?? null,
});
const pushSubscription = (r: any): PushSubscriptionRow => ({
  sessionRef: r.session_ref ?? null,
  sessionExpiresAt: r.session_expires_at?.toISOString?.() ?? r.session_expires_at ?? null,
  endpoint: r.endpoint,
  p256dh: r.p256dh,
  auth: r.auth,
  email: r.email ?? null,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
});
const steps = (r: any): StepsRow => ({
  id: r.id,
  email: r.email,
  date: r.date,
  hit: r.hit === true,
  steps: r.steps ?? null,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
});
const leaveBalance = (r: any): LeaveBalanceRow => ({
  email: r.email,
  year: Number(r.year),
  // Columns are nullable so an admin can leave a type blank rather than assert a zero.
  available: Object.fromEntries(
    (["cl", "sl", "el", "fl"] as const).filter((k) => r[k] !== null && r[k] !== undefined).map((k) => [k, Number(r[k])]),
  ),
  reconciledRequestIds: r.reconciled_request_ids ?? undefined,
  asOf: r.as_of?.toISOString?.() ?? r.as_of,
  updatedBy: r.updated_by ?? null,
});
const away = (r: any): AwayRow => ({
  id: r.id,
  email: r.email,
  type: r.type,
  leaveType: r.leave_type ?? null,
  halfDay: r.half_day ?? false,
  days: Number(r.days ?? 0),
  startDate: r.start_date,
  endDate: r.end_date,
  reason: r.reason,
  status: r.status,
  submitterRef: r.submitter_ref,
  decidedBy: r.decided_by ?? null,
  decidedAt: r.decided_at?.toISOString?.() ?? r.decided_at ?? null,
  decisionNote: r.decision_note ?? "",
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
});
const event = (r: any): EventRow => ({
  ...(r.updated_at ? {updatedAt:r.updated_at?.toISOString?.() ?? r.updated_at} : {}),
  ...(r.cancelled_at ? {cancelledAt:r.cancelled_at?.toISOString?.() ?? r.cancelled_at} : {}),
  id: r.id,
  title: r.title,
  body: r.body,
  category: r.category,
  startsAt: r.starts_at?.toISOString?.() ?? r.starts_at,
  endsAt: r.ends_at?.toISOString?.() ?? r.ends_at ?? null,
  location: r.location,
  createdBy: r.created_by,
  createdAt: r.created_at?.toISOString?.() ?? r.created_at,
});

class PgStore implements Store {
  async addNotice(row: NoticeRow): Promise<NoticeRow> {
    const safe = row.anonymous ? { ...row, authorEmail: null, authorName: null } : row;
    await this.q(`INSERT INTO notices (id, data, created_at) VALUES ($1,$2::jsonb,$3)`, [safe.id, JSON.stringify(safe), safe.createdAt]);
    return safe;
  }
  async listNotices(limit: number, filter?: NoticeFilter): Promise<NoticeRow[]> {
    // Filters read keys inside the JSON blob; no column or index is added.
    const where: string[] = [];
    const args: unknown[] = [limit];
    if (filter?.kinds) { args.push(filter.kinds); where.push(`data->>'kind' = ANY($${args.length}::text[])`); }
    if (filter?.occasion === "only") where.push(`data->>'occasion' IS NOT NULL`);
    if (filter?.occasion === "exclude") where.push(`data->>'occasion' IS NULL`);
    const res = await this.q(`SELECT data FROM notices${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT $1`, args);
    return res.rows.map(r => r.data);
  }
  async updateNotice(id: string, patch: NoticePatch): Promise<boolean> {
    // Only these keys, merged atomically into the JSON blob; no column is added.
    const safe: NoticePatch = {};
    for (const k of ["status", "reply", "decidedAt"] as const) if (patch[k] !== undefined) (safe as Record<string, unknown>)[k] = patch[k];
    const res = await this.q(`UPDATE notices SET data = data || $2::jsonb WHERE id = $1`, [id, JSON.stringify(safe)]);
    return !!res.rowCount;
  }
  async deleteNotice(id: string) {
    await this.init();
    const client = await this.db().connect();
    try {
      await client.query("BEGIN");
      const res = await client.query(`DELETE FROM notices WHERE id = $1`, [id]);
      await client.query(`DELETE FROM notice_reports WHERE notice_id = $1`, [id]);
      await client.query("COMMIT");
      return !!res.rowCount;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async toggleNoticeReaction(id: string, email: string, emoji: string) {
    // Lock the parent row so concurrent toggles cannot both observe an absent reaction.
    await this.init();
    const client = await this.db().connect();
    try {
      await client.query("BEGIN");
      const found = await client.query(`SELECT id FROM notices WHERE id = $1 FOR UPDATE`, [id]);
      if (!found.rowCount) { await client.query("COMMIT"); return false; }
      const removed = await client.query(`DELETE FROM notice_reactions WHERE notice_id=$1 AND email=$2 AND emoji=$3`, [id,email,emoji]);
      if (!removed.rowCount) await client.query(`INSERT INTO notice_reactions (notice_id,email,emoji) VALUES ($1,$2,$3)`, [id,email,emoji]);
      await client.query("COMMIT");
      return true;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
  async listNoticeReactions(ids: string[]): Promise<NoticeReaction[]> {
    const res = await this.q(`SELECT notice_id AS "noticeId", email, emoji FROM notice_reactions WHERE notice_id = ANY($1::text[])`, [ids]);
    return res.rows;
  }
  async getWorkspaceProfile(email: string): Promise<WorkspaceProfile | null> {
    const res = await this.q(`SELECT email, data FROM workspace_profiles WHERE email = $1`, [email]);
    return res.rows[0] ? { ...res.rows[0].data, email } : null;
  }
  async listWorkspaceProfiles(): Promise<WorkspaceProfile[]> {
    const res = await this.q(`SELECT email, data FROM workspace_profiles ORDER BY email`);
    return res.rows.map((r) => ({ ...r.data, email: r.email }));
  }
  async saveWorkspaceProfile(email: string, patch: Partial<Omit<WorkspaceProfile, "email">>): Promise<WorkspaceProfile> {
    const defaults = { designation: "", department: "", project: "", floor: "", desk: "", focus: "", mode: null, presenceDate: "" };
    const res = await this.q(`INSERT INTO workspace_profiles (email, data) VALUES ($1, $2::jsonb)
      ON CONFLICT (email) DO UPDATE SET data = workspace_profiles.data || $3::jsonb RETURNING data`,
      [email, JSON.stringify({ ...defaults, ...patch }), JSON.stringify(patch)]);
    return { ...res.rows[0].data, email };
  }
  private pool: Pool | null = null;
  private ready: Promise<void> | null = null;

  private db() {
    if (!this.pool) {
      this.pool = new Pool(pgConfig());
      // An idle client dropping (e.g. pooler restart) must not crash the process.
      this.pool.on("error", (err) => console.error("[pg] idle client error:", err.message));
    }
    return this.pool;
  }

  // Creates tables once per instance. A transaction-scoped advisory lock stops concurrent cold
  // starts racing on CREATE TABLE (and works through transaction-mode poolers). A failed init is
  // not cached, so the next query retries instead of failing forever.
  private init() {
    this.ready ??= (async () => {
      const client = await this.db().connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock($1)", [SCHEMA_LOCK]);
        await client.query(SCHEMA);
        // One-time copy of the single-round tea list into per-round answers (they were all
        // afternoon "yes"). Runs after the whole schema, so both tables exist even on an empty
        // database, and a marker row makes it happen once, not on every start.
        const copied = await client.query(`SELECT 1 FROM settings WHERE key = 'migrated:tea_answers'`);
        if (!copied.rowCount) {
          await client.query(`INSERT INTO tea_answers (date, round, email, going, created_at) SELECT date, 'pm', email, true, created_at FROM tea_rounds ON CONFLICT DO NOTHING`);
          await client.query(`INSERT INTO settings (key, value) VALUES ('migrated:tea_answers', 'true'::jsonb) ON CONFLICT DO NOTHING`);
        }
        // Birthdays now show by default. Once: a birthday someone chose not to show stays hidden.
        const hidden = await client.query(`SELECT 1 FROM settings WHERE key = 'migrated:hide_birthday'`);
        if (!hidden.rowCount) {
          await client.query(`UPDATE employees SET hide_birthday = true WHERE birthday IS NOT NULL AND show_birthday = false`);
          await client.query(`INSERT INTO settings (key, value) VALUES ('migrated:hide_birthday', 'true'::jsonb) ON CONFLICT DO NOTHING`);
        }
        const folded = await client.query(`SELECT 1 FROM settings WHERE key = 'migrated:attendance_daily'`);
        if (!folded.rowCount) {
          await client.query(`
            DO $$
            DECLARE
              has_open_idx boolean;
              has_dups boolean;
              has_unique boolean;
            BEGIN
              SELECT to_regclass('attendance_open_session') IS NOT NULL INTO has_open_idx;
              SELECT EXISTS (SELECT 1 FROM attendance GROUP BY email, date HAVING COUNT(*) > 1) INTO has_dups;
              SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_email_date_key' AND conrelid = 'attendance'::regclass) INTO has_unique;
              IF has_open_idx OR has_dups THEN
                ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_email_date_key;
                DROP INDEX IF EXISTS attendance_open_session;
                UPDATE attendance a SET check_out_at = s.final_out
                  FROM (SELECT email, date,
                          CASE WHEN COUNT(*) FILTER (WHERE check_out_at IS NULL) > 0 THEN NULL
                               ELSE MAX(check_out_at) END AS final_out
                        FROM attendance GROUP BY email, date) s
                  WHERE a.email = s.email AND a.date = s.date;
                DELETE FROM attendance a USING attendance b
                  WHERE a.email = b.email AND a.date = b.date
                    AND (a.check_in_at > b.check_in_at OR (a.check_in_at = b.check_in_at AND a.ctid > b.ctid));
                ALTER TABLE attendance ADD CONSTRAINT attendance_email_date_key UNIQUE (email, date);
              ELSIF NOT has_unique THEN
                ALTER TABLE attendance ADD CONSTRAINT attendance_email_date_key UNIQUE (email, date);
              END IF;
            END $$;
          `);
          await client.query(`DELETE FROM notice_reports WHERE notice_id NOT IN (SELECT id FROM notices)`);
          await client.query(`INSERT INTO settings (key, value) VALUES ('migrated:attendance_daily', 'true'::jsonb) ON CONFLICT DO NOTHING`);
        }
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    })().catch((err) => {
      this.ready = null;
      throw err;
    });
    return this.ready;
  }

  private async q(text: string, params: unknown[] = []) {
    await this.init();
    return this.db().query(text, params);
  }

  // One row per person per day: a fresh check-in reopens the day's row (back in = in again),
  // so the row's check_in_at is always the most recent arrival.
  async checkIn(row: AttendanceRow) {
    const res = await this.q(
      `INSERT INTO attendance (id, email, date, check_in_at, lat, lng, accuracy_m, declared_mode, checked_out)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false)
       ON CONFLICT (email, date) DO UPDATE
       SET declared_mode = CASE WHEN (attendance.checked_out OR attendance.check_out_at IS NOT NULL) THEN EXCLUDED.declared_mode ELSE CASE WHEN $9 THEN EXCLUDED.declared_mode ELSE attendance.declared_mode END END,
           check_in_at = CASE WHEN (attendance.checked_out OR attendance.check_out_at IS NOT NULL) THEN EXCLUDED.check_in_at ELSE attendance.check_in_at END,
           lat = CASE WHEN (attendance.checked_out OR attendance.check_out_at IS NOT NULL) THEN EXCLUDED.lat ELSE attendance.lat END,
           lng = CASE WHEN (attendance.checked_out OR attendance.check_out_at IS NOT NULL) THEN EXCLUDED.lng ELSE attendance.lng END,
           accuracy_m = CASE WHEN (attendance.checked_out OR attendance.check_out_at IS NOT NULL) THEN EXCLUDED.accuracy_m ELSE attendance.accuracy_m END,
           check_out_at = NULL,
           checked_out = false
       RETURNING *`,
      [row.id, row.email, row.date, row.checkInAt, row.lat, row.lng, row.accuracyM, row.declaredMode ?? null, row.declaredMode !== undefined],
    );
    // Repeated check-in preserves arrival/evidence while allowing an explicit declaration change.
    return res.rows[0] ? attendance(res.rows[0]) : (await this.getAttendance(row.email, row.date))!;
  }
  async votePoll(noticeId: string, email: string, option: number | null) {
    const exists = await this.q(`SELECT 1 FROM notices WHERE id = $1`, [noticeId]);
    if (!exists.rowCount) return false;
    if (option === null) await this.q(`DELETE FROM poll_votes WHERE notice_id = $1 AND email = $2`, [noticeId, email]);
    else await this.q(`INSERT INTO poll_votes (notice_id, email, option) VALUES ($1,$2,$3) ON CONFLICT (notice_id, email) DO UPDATE SET option = EXCLUDED.option`, [noticeId, email, option]);
    return true;
  }
  async listPollVotes(ids: string[]) {
    if (!ids.length) return [];
    const res = await this.q(`SELECT notice_id, email, option FROM poll_votes WHERE notice_id = ANY($1)`, [ids]);
    return res.rows.map((r) => ({ noticeId: r.notice_id, email: r.email, option: r.option }));
  }
  // The afternoon round, for callers from before rounds existed.
  async setTea(date: string, email: string, going: boolean) {
    await this.setTeaAnswer(date, "pm", email, going ? true : null);
  }
  async listTea(date: string) {
    const res = await this.q(`SELECT * FROM tea_answers WHERE date = $1 AND round = 'pm' AND going ORDER BY created_at`, [date]);
    return res.rows.map((r) => ({ date: r.date, email: r.email, createdAt: r.created_at?.toISOString?.() ?? r.created_at }));
  }
  async setTeaAnswer(date: string, round: TeaRound, email: string, going: boolean | null) {
    if (going === null) await this.q(`DELETE FROM tea_answers WHERE date = $1 AND round = $2 AND email = $3`, [date, round, email]);
    else await this.q(`INSERT INTO tea_answers (date, round, email, going, created_at) VALUES ($1,$2,$3,$4,now()) ON CONFLICT (date, round, email) DO UPDATE SET going = EXCLUDED.going`, [date, round, email, going]);
  }
  async listTeaAnswers(date: string) {
    const res = await this.q(`SELECT * FROM tea_answers WHERE date = $1 ORDER BY created_at`, [date]);
    return res.rows.map((r) => ({ date: r.date, round: r.round as TeaRound, email: r.email, going: r.going, createdAt: r.created_at?.toISOString?.() ?? r.created_at }));
  }
  async setSnackPick(date: string, voterRef: string, itemId: string | null, backupId: string | null = null) {
    if (itemId === null) await this.q(`DELETE FROM snack_picks WHERE date = $1 AND voter_ref = $2`, [date, voterRef]);
    else await this.q(`INSERT INTO snack_picks (date, voter_ref, item_id, backup_id) VALUES ($1,$2,$3,$4) ON CONFLICT (date, voter_ref) DO UPDATE SET item_id = EXCLUDED.item_id, backup_id = EXCLUDED.backup_id`, [date, voterRef, itemId, backupId]);
  }
  async setSnackOrder(date: string, at: string | null) {
    await this.init();
    const client = await this.db().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [SNACK_ORDER_KEY]);
      const current = await client.query<{ value: SnackOrder | null }>("SELECT value FROM settings WHERE key = $1", [SNACK_ORDER_KEY]);
      const order = current.rows[0]?.value;
      if (at && order?.date !== date) {
        const picked = await client.query(`SELECT id, ordered_at FROM snack_items
          WHERE status = 'shelf' AND id IN (SELECT item_id FROM snack_picks WHERE date = $1) FOR UPDATE`, [date]);
        const previous = Object.fromEntries(picked.rows.map((item) => {
          return [item.id, item.ordered_at?.toISOString() ?? null];
        }));
        await client.query("UPDATE snack_items SET ordered_at = $1 WHERE id = ANY($2::text[])", [at, Object.keys(previous)]);
        await client.query(`INSERT INTO settings (key, value) VALUES ($1, $2::jsonb)
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [SNACK_ORDER_KEY, JSON.stringify({ date, at, previous } satisfies SnackOrder)]);
      } else if (!at && order?.date === date) {
        if (order.previous) {
          await client.query(`UPDATE snack_items AS item SET ordered_at = prior.value::timestamptz
            FROM jsonb_each_text($1::jsonb) AS prior
            WHERE item.id = prior.key AND item.status = 'shelf' AND item.ordered_at = $2`, [JSON.stringify(order.previous), order.at]);
        } else {
          await client.query("UPDATE snack_items SET ordered_at = NULL WHERE status = 'shelf' AND ordered_at = $1", [order.at]);
        }
        await client.query("DELETE FROM settings WHERE key = $1", [SNACK_ORDER_KEY]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  async listSnackPicks(date: string) {
    const res = await this.q(`SELECT item_id, voter_ref, backup_id FROM snack_picks WHERE date = $1`, [date]);
    return res.rows.map((r) => ({ itemId: r.item_id as string, voterRef: r.voter_ref as string, backupId: (r.backup_id as string | null) ?? null }));
  }
  async getSetting<T = unknown>(key: string) {
    const res = await this.q(`SELECT value FROM settings WHERE key = $1`, [key]);
    return (res.rows[0]?.value ?? null) as T | null;
  }
  async setSetting(key: string, value: unknown) {
    await this.q(`INSERT INTO settings (key, value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, JSON.stringify(value)]);
  }
  async addSnack(row: SnackItem) {
    await this.q(`INSERT INTO snack_items (id, name, note, status, ordered_at, created_at, price, section, veg, emoji, min_qty, off_on, photo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [row.id, row.name, row.note, row.status, row.orderedAt, row.createdAt, row.price ?? null, row.section ?? null, row.veg ?? true, row.emoji ?? null, row.minQty ?? null, row.offOn ?? null, row.photo ? JSON.stringify(row.photo) : null]);
    return row;
  }
  async getSnack(id: string) {
    const res = await this.q(`SELECT * FROM snack_items WHERE id = $1`, [id]);
    return res.rows[0] ? snack(res.rows[0]) : null;
  }
  async listSnacks() {
    const res = await this.q(`SELECT * FROM snack_items ORDER BY created_at`);
    return res.rows.map(snack);
  }
  async setSnackStatus(id: string, status: SnackItem["status"], orderedAt: string | null) {
    const res = await this.q(`UPDATE snack_items SET status = $2, ordered_at = $3 WHERE id = $1`, [id, status, orderedAt]);
    return (res.rowCount ?? 0) > 0;
  }
  async updateSnack(id: string, patch: SnackPatch) {
    const keys = (Object.keys(patch) as (keyof SnackPatch)[]).filter((k) => patch[k] !== undefined && k in SNACK_COLUMNS);
    if (!keys.length) return !!(await this.getSnack(id));
    const sets = keys.map((k, i) => `${SNACK_COLUMNS[k]} = $${i + 2}`).join(", ");
    // jsonb takes the photo as JSON text; the rest are plain values.
    const value = (k: keyof SnackPatch) => (k === "photo" && patch.photo ? JSON.stringify(patch.photo) : patch[k]);
    const res = await this.q(`UPDATE snack_items SET ${sets} WHERE id = $1`, [id, ...keys.map(value)]);
    return (res.rowCount ?? 0) > 0;
  }
  async toggleSnackVote(itemId: string, voterRef: string) {
    await this.init();
    const client = await this.db().connect();
    try {
      await client.query("BEGIN");
      const exists = await client.query(`SELECT 1 FROM snack_items WHERE id = $1 FOR UPDATE`, [itemId]);
      if (!exists.rowCount) { await client.query("COMMIT"); return null; }
      const removed = await client.query(`DELETE FROM snack_votes WHERE item_id = $1 AND voter_ref = $2`, [itemId, voterRef]);
      if (removed.rowCount) { await client.query("COMMIT"); return false; }
      await client.query(`INSERT INTO snack_votes (item_id, voter_ref) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [itemId, voterRef]);
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  async listSnackVotes() {
    const res = await this.q(`SELECT item_id, voter_ref FROM snack_votes`);
    return res.rows.map((r) => ({ itemId: r.item_id, voterRef: r.voter_ref }));
  }
  async clearSnackVotes(itemId: string) {
    await this.q(`DELETE FROM snack_votes WHERE item_id = $1`, [itemId]);
  }
  async addBook(row: BookRow) {
    await this.q(`INSERT INTO books (id, title, author, created_at) VALUES ($1,$2,$3,$4)`, [row.id, row.title, row.author, row.createdAt]);
    return row;
  }
  async listBooks() {
    const res = await this.q(`SELECT * FROM books ORDER BY created_at`);
    return res.rows.map((r) => ({ id: r.id, title: r.title, author: r.author, createdAt: r.created_at?.toISOString?.() ?? r.created_at }));
  }
  async setReading(row: ReadingRow) {
    await this.q(
      `INSERT INTO readings (email, book_id, status, page, pages, updated_at) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (email, book_id) DO UPDATE SET status = EXCLUDED.status, page = EXCLUDED.page, pages = EXCLUDED.pages, updated_at = EXCLUDED.updated_at`,
      [row.email, row.bookId, row.status, row.page, row.pages, row.updatedAt],
    );
    return row;
  }
  async clearReading(email: string, bookId: string) {
    await this.q(`DELETE FROM readings WHERE email = $1 AND book_id = $2`, [email, bookId]);
  }
  async listReadings() {
    const res = await this.q(`SELECT * FROM readings`);
    return res.rows.map((r) => ({ email: r.email, bookId: r.book_id, status: r.status, page: r.page, pages: r.pages, updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at }));
  }
  async setBirthday(email: string, birthday: string | null) {
    const res = await this.q(`UPDATE employees SET birthday = $2 WHERE email = $1`, [email, birthday]);
    return (res.rowCount ?? 0) > 0;
  }
  async setBirthdayHidden(email: string, hidden: boolean) {
    const res = await this.q(`UPDATE employees SET hide_birthday = $2 WHERE email = $1`, [email, hidden]);
    return (res.rowCount ?? 0) > 0;
  }
  async markDay(row: AttendanceRow) {
    const res = await this.q(
      `INSERT INTO attendance (id, email, date, check_in_at, office_at, lat, lng, accuracy_m, declared_mode, source, checked_out)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (email, date) DO UPDATE
       SET check_in_at = EXCLUDED.check_in_at, check_out_at = NULL, checked_out = EXCLUDED.checked_out, office_at = EXCLUDED.office_at, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
           accuracy_m = EXCLUDED.accuracy_m, declared_mode = EXCLUDED.declared_mode, source = EXCLUDED.source
       RETURNING *`,
      [row.id, row.email, row.date, row.checkInAt, row.officeAt ?? null, row.lat, row.lng, row.accuracyM, row.declaredMode ?? null, row.source ?? null, Boolean(row.checkedOut)],
    );
    return attendance(res.rows[0]);
  }
  async clearDay(email: string, date: string) {
    const res = await this.q(`DELETE FROM attendance WHERE email = $1 AND date = $2`, [email, date]);
    return (res.rowCount ?? 0) > 0;
  }
  async addAttendanceChange(row: AttendanceChangeRow) {
    await this.q(`INSERT INTO attendance_changes (id, email, date, from_mode, to_mode, changed_by, kind, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [row.id, row.email, row.date, row.from, row.to, row.by, row.kind, row.at]);
    return row;
  }
  async listAttendanceChanges(email: string, limit: number) {
    const res = await this.q(`SELECT * FROM attendance_changes WHERE email = $1 ORDER BY at DESC LIMIT $2`, [email, limit]);
    return res.rows.map(attendanceChange);
  }
  async setOfficeExempt(email: string, exempt: boolean) {
    const res = await this.q(`UPDATE employees SET office_exempt = $2 WHERE email = $1`, [email, exempt]);
    return (res.rowCount ?? 0) > 0;
  }
  async setPlanOverride(email: string, date: string, planned: boolean | null) {
    if (planned === null) await this.q(`DELETE FROM plan_overrides WHERE email = $1 AND date = $2`, [email, date]);
    else await this.q(`INSERT INTO plan_overrides (email, date, planned) VALUES ($1,$2,$3) ON CONFLICT (email, date) DO UPDATE SET planned = EXCLUDED.planned`, [email, date, planned]);
  }
  async listPlanOverrides(email: string, from: string, to: string) {
    const res = await this.q(`SELECT email, date, planned FROM plan_overrides WHERE email = $1 AND date >= $2 AND date <= $3 ORDER BY date`, [email, from, to]);
    return res.rows.map(planOverride);
  }
  async listPlanOverridesOn(date: string) {
    const res = await this.q(`SELECT email, date, planned FROM plan_overrides WHERE date = $1 ORDER BY email`, [date]);
    return res.rows.map(planOverride);
  }
  async listClosedDays(from: string, to: string) {
    const res = await this.q(`SELECT * FROM closed_days WHERE date >= $1 AND date <= $2 ORDER BY date`, [from, to]);
    return res.rows.map(closedDay);
  }
  async addClosedDay(row: ClosedDayRow) {
    const res = await this.q(`INSERT INTO closed_days (date, reason, created_by, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (date) DO NOTHING`, [row.date, row.reason, row.createdBy, row.createdAt]);
    return (res.rowCount ?? 0) > 0;
  }
  async removeClosedDay(date: string) {
    const res = await this.q(`DELETE FROM closed_days WHERE date = $1`, [date]);
    return (res.rowCount ?? 0) > 0;
  }
  async listClaims(email: string | null) {
    const res = email
      ? await this.q(`SELECT * FROM claims WHERE lower(email) = lower($1) ORDER BY created_at DESC, id DESC`, [email])
      : await this.q(`SELECT * FROM claims ORDER BY created_at DESC, id DESC`);
    return res.rows.map(claimRow);
  }
  async getClaim(id: string) {
    const res = await this.q(`SELECT * FROM claims WHERE id = $1`, [id]);
    return res.rows[0] ? claimRow(res.rows[0]) : null;
  }
  async addClaim(c: ClaimRow) {
    await this.q(`INSERT INTO claims (id, email, category, purpose, amount_paise, spent_at, status, decided_by, decided_at, reason, paid_by, paid_at, paid_ref, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [c.id, c.email, c.category, c.purpose, c.amountPaise, c.spentAt, c.status, c.decidedBy, c.decidedAt, c.reason, c.paidBy, c.paidAt, c.paidRef, c.createdAt, c.updatedAt]);
  }
  async updateClaim(id: string, from: ClaimStatus[], patch: ClaimPatch, updatedAt: string) {
    const keys = (Object.keys(patch) as (keyof ClaimPatch)[]).filter((k) => patch[k] !== undefined && k in CLAIM_COLUMNS);
    const sets = keys.map((k, i) => `${CLAIM_COLUMNS[k]} = $${i + 3}`);
    const res = await this.q(`UPDATE claims SET ${[...sets, `updated_at = $${keys.length + 3}`].join(", ")} WHERE id = $1 AND status = ANY($2) RETURNING *`, [id, from, ...keys.map((k) => patch[k]), updatedAt]);
    return res.rows[0] ? claimRow(res.rows[0]) : null;
  }
  async addFixRequest(f: FixRequestRow) {
    const res = await this.q(`INSERT INTO fix_requests (id, email, date, from_mode, to_mode, reason, status, note, decided_by, decided_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING *`,
      [f.id, f.email, f.date, f.from, f.to, f.reason, f.status, f.note, f.decidedBy, f.decidedAt, f.createdAt]);
    return res.rows[0] ? fixRow(res.rows[0]) : null;
  }
  async listFixRequests(q: { email?: string; status?: FixStatus }) {
    const res = await this.q(`SELECT * FROM fix_requests WHERE ($1::text IS NULL OR lower(email) = lower($1)) AND ($2::text IS NULL OR status = $2) ORDER BY created_at DESC, id DESC`, [q.email ?? null, q.status ?? null]);
    return res.rows.map(fixRow);
  }
  async getFixRequest(id: string) {
    const res = await this.q(`SELECT * FROM fix_requests WHERE id = $1`, [id]);
    return res.rows[0] ? fixRow(res.rows[0]) : null;
  }
  async decideFixRequest(id: string, _from: "pending", p: { status: Exclude<FixStatus, "pending">; note: string; decidedBy: string | null; decidedAt: string }) {
    const res = await this.q(`UPDATE fix_requests SET status = $2, note = $3, decided_by = $4, decided_at = $5 WHERE id = $1 AND status = 'pending'`, [id, p.status, p.note, p.decidedBy, p.decidedAt]);
    return (res.rowCount ?? 0) > 0;
  }
  async addClaimFile(f: ClaimFileRow, data: string | null) {
    await this.q(`INSERT INTO claim_files (id, claim_id, kind, name, mime, size, storage, key, data, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [f.id, f.claimId, f.kind, f.name, f.mime, f.size, f.storage, f.key, data, f.createdAt]);
  }
  async listClaimFiles(ids: string[]) {
    const res = await this.q(`SELECT id, claim_id, kind, name, mime, size, storage, key, created_at FROM claim_files WHERE claim_id = ANY($1) ORDER BY created_at, id`, [ids]);
    return res.rows.map(claimFileRow);
  }
  async getClaimFile(id: string) {
    const res = await this.q(`SELECT * FROM claim_files WHERE id = $1`, [id]);
    return res.rows[0] ? { row: claimFileRow(res.rows[0]), data: res.rows[0].data as string | null } : null;
  }
  async listDevices() {
    const res = await this.q(`SELECT * FROM devices ORDER BY kind, name`);
    return res.rows.map(deviceRow);
  }
  async getDevice(id: string) {
    const res = await this.q(`SELECT * FROM devices WHERE id = $1`, [id]);
    return res.rows[0] ? deviceRow(res.rows[0]) : null;
  }
  async addDevice(d: DeviceRow) {
    await this.q(`INSERT INTO devices (id, kind, name, model, serial, team, owner_email, owner_accepted, status, note, created_by, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [d.id, d.kind, d.name, d.model, d.serial, d.team, d.ownerEmail, d.ownerAccepted, d.status, d.note, d.createdBy, d.createdAt, d.updatedAt]);
  }
  async updateDevice(id: string, patch: DevicePatch, updatedAt: string) {
    const keys = (Object.keys(patch) as (keyof DevicePatch)[]).filter((k) => patch[k] !== undefined && k in DEVICE_COLUMNS);
    const sets = keys.map((k, i) => `${DEVICE_COLUMNS[k]} = $${i + 2}`);
    const res = await this.q(`UPDATE devices SET ${[...sets, `updated_at = $${keys.length + 2}`].join(", ")} WHERE id = $1 RETURNING *`, [id, ...keys.map((k) => patch[k]), updatedAt]);
    return res.rows[0] ? deviceRow(res.rows[0]) : null;
  }
  async removeDevice(id: string) {
    const res = await this.q(`DELETE FROM devices WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }
  async addDeviceLog(l: DeviceLogRow) {
    await this.q(`INSERT INTO device_log (id, device_id, email, action, note, at) VALUES ($1,$2,$3,$4,$5,$6)`, [l.id, l.deviceId, l.email, l.action, l.note, l.at]);
  }
  async listDeviceLog(ids: string[] | null, limit: number) {
    const res = ids
      ? await this.q(`SELECT * FROM device_log WHERE device_id = ANY($1) ORDER BY at DESC, id DESC LIMIT $2`, [ids, limit])
      : await this.q(`SELECT * FROM device_log ORDER BY at DESC, id DESC LIMIT $1`, [limit]);
    return res.rows.map(deviceLogRow);
  }
  async addDeviceFile(f: DeviceFileRow, data: string | null) {
    await this.q(`INSERT INTO device_files (id, device_id, log_id, name, mime, size, storage, key, data, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [f.id, f.deviceId, f.logId, f.name, f.mime, f.size, f.storage, f.key, data, f.createdAt]);
  }
  async listDeviceFiles(ids: string[]) {
    if (ids.length === 0) return [];
    const res = await this.q(`SELECT id, device_id, log_id, name, mime, size, storage, key, created_at FROM device_files WHERE device_id = ANY($1) ORDER BY created_at, id`, [ids]);
    return res.rows.map(deviceFileRow);
  }
  async getDeviceFile(id: string) {
    const res = await this.q(`SELECT * FROM device_files WHERE id = $1`, [id]);
    return res.rows[0] ? { row: deviceFileRow(res.rows[0]), data: res.rows[0].data as string | null } : null;
  }
  async setOfficeDays(email: string, days: number[]) {
    const res = await this.q(`UPDATE employees SET office_days = $2::jsonb WHERE email = $1`, [email, JSON.stringify([...days].sort((a, b) => a - b))]);
    return (res.rowCount ?? 0) > 0;
  }
  async checkOut(email: string, date: string, at: string | null = null) {
    const res = await this.q(
      `UPDATE attendance SET checked_out = true, check_out_at = $3 WHERE email = $1 AND date = $2 AND NOT checked_out AND check_out_at IS NULL RETURNING *`,
      [email, date, at ?? null],
    );
    return res.rows[0] ? attendance(res.rows[0]) : null;
  }
  async getAttendance(email: string, date: string) {
    const res = await this.q(`SELECT * FROM attendance WHERE email = $1 AND date = $2`, [email, date]);
    return res.rows[0] ? attendance(res.rows[0]) : null;
  }
  async listAttendanceRange(email: string, fromDate: string, toDate: string) {
    const res = await this.q(
      `SELECT * FROM attendance WHERE email = $1 AND date BETWEEN $2 AND $3 ORDER BY date, check_in_at`,
      [email, fromDate, toDate],
    );
    return res.rows.map(attendance);
  }
  async listAttendance(date: string) {
    const res = await this.q(`SELECT * FROM attendance WHERE date = $1 ORDER BY check_in_at`, [date]);
    return res.rows.map(attendance);
  }
  async addGrievance(row: GrievanceRow) {
    const res = await this.q(
      `INSERT INTO grievances (id, body, display_name, image, urgent, submitter_ref, status, created_at, topic)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      // Never persist a device-linked ref — "anonymous" must survive a DB leak.
      [row.id, row.body, row.displayName, row.image, row.urgent, "anon", row.status, row.createdAt, row.topic ?? null],
    );
    return grievance(res.rows[0]);
  }
  async setGrievanceStatus(id: string, status: GrievanceStatus) {
    const res = await this.q(`UPDATE grievances SET status = $2, updated_at = NOW() WHERE id = $1`, [id, status]);
    return (res.rowCount ?? 0) > 0;
  }
  async setGrievanceReply(id: string, reply: string | null) {
    const res = await this.q(`UPDATE grievances SET reply = $2, updated_at = NOW() WHERE id = $1`, [id, reply]);
    return (res.rowCount ?? 0) > 0;
  }
  async addNoticeReport(noticeId: string, reporterRef: string) {
    const res = await this.q(`INSERT INTO notice_reports (notice_id, reporter_ref, at) VALUES ($1,$2,now()) ON CONFLICT DO NOTHING`, [noticeId, reporterRef]);
    return (res.rowCount ?? 0) > 0;
  }
  async clearNoticeReports(noticeId: string) {
    await this.q(`DELETE FROM notice_reports WHERE notice_id = $1`, [noticeId]);
  }
  async countNoticeReports() {
    const res = await this.q(`SELECT notice_id, count(*)::int AS n FROM notice_reports GROUP BY notice_id`);
    return Object.fromEntries(res.rows.map((r: any) => [r.notice_id, r.n as number]));
  }
  async listGrievances() {
    const res = await this.q(`SELECT * FROM grievances ORDER BY urgent DESC, created_at DESC`);
    return res.rows.map(grievance);
  }
  async listGrievancesByIds(ids: string[], limit: number) {
    if (ids.length === 0) return [];
    const res = await this.q(
      `SELECT * FROM grievances WHERE id = ANY($1) ORDER BY created_at DESC LIMIT $2`,
      [ids, limit],
    );
    return res.rows.map(grievance);
  }
  async addWifi(row: WifiRow) {
    const res = await this.q(
      `INSERT INTO wifi (id, quality, note, down_mbps, up_mbps, created_at, area, email, issue, delay_ms, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [row.id, row.quality, row.note, row.downMbps, row.upMbps, row.createdAt, row.area ?? null, row.email ?? null, row.issue ?? null, row.delayMs ?? null, row.status ?? null],
    );
    return wifi(res.rows[0]);
  }
  async updateWifi(id: string, email: string, patch: { area: string | null; note: string }) {
    const res = await this.q(
      `UPDATE wifi SET area = $3, note = $4 WHERE id = $1 AND email = $2 AND status = 'new' RETURNING *`,
      [id, email, patch.area, patch.note],
    );
    return res.rows[0] ? wifi(res.rows[0]) : null;
  }
  async listWifi(limit: number) {
    const res = await this.q(`SELECT * FROM wifi ORDER BY created_at DESC LIMIT $1`, [limit]);
    return res.rows.map(wifi);
  }
  async listWifiByEmail(email: string, limit: number) {
    const res = await this.q(`SELECT * FROM wifi WHERE email = $1 ORDER BY created_at DESC LIMIT $2`, [email, limit]);
    return res.rows.map(wifi);
  }
  async setWifiStatus(ids: string[], to: "ack" | "fixed", by: string, at: string, note?: string | null) {
    if (!ids.length) return [];
    const res = to === "ack"
      ? await this.q(`UPDATE wifi SET status = 'ack', ack_at = $2, ack_by = $3 WHERE id = ANY($1) AND status = 'new' RETURNING *`, [ids, at, by])
      : await this.q(
        `UPDATE wifi SET status = 'fixed', ack_at = COALESCE(ack_at, $2), ack_by = COALESCE(ack_by, $3), fixed_at = $2, fixed_by = $3, fix_note = $4
         WHERE id = ANY($1) AND status IN ('new', 'ack') RETURNING *`,
        [ids, at, by, note ?? null],
      );
    return res.rows.map(wifi);
  }
  async setWifiFollowUp(id: string, text: string, by: string, at: string) {
    const res = await this.q(
      `UPDATE wifi SET follow_up = $2, follow_up_by = $3, follow_up_at = $4 WHERE id = $1 AND email IS NOT NULL RETURNING *`,
      [id, text, by, at],
    );
    return res.rows[0] ? wifi(res.rows[0]) : null;
  }
  async replyWifi(id: string, email: string, reply: "still" | "better", note: string | null, at: string) {
    const res = await this.q(
      `UPDATE wifi SET reply = $3, reply_note = $4, reply_at = $5,
         status = CASE WHEN $3 = 'still' AND status = 'fixed' THEN 'new' ELSE status END,
         reopened_at = CASE WHEN $3 = 'still' AND status = 'fixed' THEN $5::timestamptz ELSE reopened_at END
       WHERE id = $1 AND email = $2 AND status IS NOT NULL AND (status <> 'new' OR follow_up IS NOT NULL) RETURNING *`,
      [id, email, reply, note, at],
    );
    return res.rows[0] ? wifi(res.rows[0]) : null;
  }
  async addWifiCheck(row: WifiCheckRow) {
    const res = await this.q(
      `INSERT INTO wifi_checks (id, email, created_at, down_mbps, up_mbps, delay_ms, area, report_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [row.id, row.email, row.createdAt, row.downMbps, row.upMbps, row.delayMs, row.area, row.reportId],
    );
    return wifiCheck(res.rows[0]);
  }
  async setWifiCheckArea(id: string, email: string, area: string | null, sinceIso: string) {
    const res = await this.q(
      `UPDATE wifi_checks SET area = $3 WHERE id = $1 AND email = $2 AND created_at >= $4 RETURNING *`,
      [id, email, area, sinceIso],
    );
    return res.rows[0] ? wifiCheck(res.rows[0]) : null;
  }
  async listWifiChecks(sinceIso: string) {
    const res = await this.q(`SELECT * FROM wifi_checks WHERE created_at >= $1 ORDER BY created_at DESC`, [sinceIso]);
    return res.rows.map(wifiCheck);
  }
  async listWifiChecksByEmail(email: string, limit: number) {
    const res = await this.q(`SELECT * FROM wifi_checks WHERE email = $1 ORDER BY created_at DESC LIMIT $2`, [email, limit]);
    return res.rows.map(wifiCheck);
  }
  async addUsageEvents(rows: UsageEventRow[]) {
    if (rows.length === 0) return;
    const values: unknown[] = [];
    const tuples = rows.map((r, i) => {
      values.push(r.id, r.at, r.actor, r.name, r.route, JSON.stringify(r.props));
      const b = i * 6;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6}::jsonb)`;
    });
    await this.q(`INSERT INTO usage_events (id, at, actor, name, route, props) VALUES ${tuples.join(",")}`, values);
  }
  async listUsageEvents(fromIso: string, limit: number) {
    const res = await this.q(`SELECT * FROM usage_events WHERE at >= $1 ORDER BY at DESC LIMIT $2`, [fromIso, limit]);
    return res.rows.map(usageEvent);
  }
  async pruneUsageEvents(beforeIso: string) {
    const res = await this.q(`DELETE FROM usage_events WHERE at < $1`, [beforeIso]);
    return res.rowCount ?? 0;
  }
  async addAnnouncement(row: AnnouncementRow) {
    const res = await this.q(
      `INSERT INTO announcements (id, title, body, tag, created_at, important, author_name, pinned_until, author_email) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [row.id, row.title, row.body, row.tag, row.createdAt, row.important ?? false, row.authorName ?? null, row.pinnedUntil ?? null, row.authorEmail ?? null],
    );
    return announcement(res.rows[0]);
  }
  async getAnnouncement(id:string) {const res=await this.q(`SELECT * FROM announcements WHERE id=$1`,[id]);return res.rows[0]?announcement(res.rows[0]):null;}
  async deleteAnnouncement(id: string) {
    await this.q(`DELETE FROM announcement_acks WHERE announcement_id = $1`, [id]);
    await this.q(`DELETE FROM announcements WHERE id = $1`, [id]);
  }
  async listAnnouncements(limit: number) {
    const res = await this.q(`SELECT * FROM announcements ORDER BY created_at DESC LIMIT $1`, [limit]);
    return res.rows.map(announcement);
  }
  async ackAnnouncement(id: string, email: string) {
    await this.q(`INSERT INTO announcement_acks (announcement_id, email, at) VALUES ($1,$2,now()) ON CONFLICT DO NOTHING`, [id, email]);
  }
  async listAckedAnnouncementIds(email: string) {
    const res = await this.q(`SELECT announcement_id FROM announcement_acks WHERE email = $1`, [email]);
    return res.rows.map((r: any) => r.announcement_id as string);
  }
  async countAnnouncementAcks(ids: string[]) {
    const res = await this.q(`SELECT a.announcement_id, count(*)::int AS n FROM announcement_acks a LEFT JOIN employees e ON e.email = a.email
       WHERE a.announcement_id = ANY($1) AND e.left_on IS NULL GROUP BY a.announcement_id`, [ids]);
    return Object.fromEntries(ids.map((id) => [id, res.rows.find((r: any) => r.announcement_id === id)?.n ?? 0]));
  }
  async setPicture(email: string, pic: string | null) {
    // The old value is read under the row lock, so two changes at once each see the one they replaced.
    const res = await this.q(
      `UPDATE employees e SET pic = $2 FROM (SELECT email, pic FROM employees WHERE email = $1 FOR UPDATE) old
       WHERE e.email = old.email RETURNING old.pic AS previous`, [email, pic]);
    return res.rows[0] ? { ok: true, previous: (res.rows[0].previous as string | null) ?? null } : { ok: false, previous: null };
  }
  async addPhoto(f: PhotoRow, data: string | null) {
    await this.q(`INSERT INTO photos (id, email, mime, size, storage, key, data, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [f.id, f.email, f.mime, f.size, f.storage, f.key, data, f.createdAt]);
  }
  async getPhoto(id: string) {
    const res = await this.q(`SELECT * FROM photos WHERE id = $1`, [id]);
    const r = res.rows[0];
    return r ? { row: photo(r), data: (r.data as string | null) ?? null } : null;
  }
  async deletePhoto(id: string) {
    const res = await this.q(`DELETE FROM photos WHERE id = $1 RETURNING id, email, mime, size, storage, key, created_at`, [id]);
    return res.rows[0] ? photo(res.rows[0]) : null;
  }
  async setSayHi(email: string, on: boolean) {
    const res = await this.q(`UPDATE employees SET say_hi = $2 WHERE email = $1`, [email, on]);
    return (res.rowCount ?? 0) > 0;
  }
  async addHi(row: HiRow, limit: number) {
    await this.init();
    const client = await this.db().connect();
    try {
      await client.query("BEGIN");
      // One sender's sends for the day are counted and written under one lock.
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`hi:${row.date}:${row.from}`]);
      const today = await client.query(`SELECT id FROM hi_messages WHERE date = $1 AND from_email = $2`, [row.date, row.from]);
      if (today.rows.length >= limit) { await client.query("COMMIT"); return null; }
      await client.query(`INSERT INTO hi_messages (id, date, from_email, to_email, kind, at_time, reply, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [row.id, row.date, row.from, row.to, row.kind, row.atTime, row.reply, row.createdAt]);
      await client.query("COMMIT");
      return row;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
  async listHiFrom(date: string, from: string) {
    const res = await this.q(`SELECT * FROM hi_messages WHERE date = $1 AND from_email = $2 ORDER BY created_at`, [date, from]);
    return res.rows.map(hiRow);
  }
  async listHiTo(date: string, to: string) {
    const res = await this.q(`SELECT * FROM hi_messages WHERE date = $1 AND to_email = $2 ORDER BY created_at`, [date, to]);
    return res.rows.map(hiRow);
  }
  async setHiReply(id: string, to: string, reply: "yes" | "no") {
    const res = await this.q(`UPDATE hi_messages SET reply = $3, replied_at = now() WHERE id = $1 AND to_email = $2 AND reply IS NULL AND kind IN ('chai','lunch','walk')`, [id, to, reply]);
    return (res.rowCount ?? 0) > 0;
  }
  async setStepsLeague(email: string, on: boolean) {
    const res = await this.q(`UPDATE employees SET steps_league = $2 WHERE email = $1`, [email, on]);
    return (res.rowCount ?? 0) > 0;
  }
  async addNudge(date: string, from: string, to: string) {
    const res = await this.q(`INSERT INTO nudges (date, from_email, to_email) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [date, from, to]);
    return (res.rowCount ?? 0) > 0;
  }
  async listNudgesFrom(date: string, from: string) {
    const res = await this.q(`SELECT to_email FROM nudges WHERE date = $1 AND from_email = $2`, [date, from]);
    return res.rows.map((r: any) => r.to_email as string);
  }
  async addCheckinNudges(rows: CheckinNudgeRow[]) {
    if (!rows.length) return [];
    const res = await this.q(
      `INSERT INTO checkin_nudges (date, email, nudged_by, at)
       SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::timestamptz[])
       ON CONFLICT (date, email) DO NOTHING
       RETURNING *`,
      [rows.map((r) => r.date), rows.map((r) => r.email), rows.map((r) => r.by), rows.map((r) => r.at)],
    );
    return res.rows.map(checkinNudge);
  }
  async listCheckinNudges(date: string) {
    const res = await this.q(`SELECT * FROM checkin_nudges WHERE date = $1 ORDER BY email`, [date]);
    return res.rows.map(checkinNudge);
  }
  async setSnooze(row: SnoozeRow, now: string) {
    await this.q(`DELETE FROM snoozes WHERE email = $1 AND until <= $2`, [row.email, now]);
    await this.q(
      `INSERT INTO snoozes (email, item_id, until) VALUES ($1, $2, $3)
       ON CONFLICT (email, item_id) DO UPDATE SET until = EXCLUDED.until`,
      [row.email, row.itemId, row.until],
    );
  }
  async clearSnooze(email: string, itemId: string) {
    await this.q(`DELETE FROM snoozes WHERE email = $1 AND item_id = $2`, [email, itemId]);
  }
  async listSnoozes(email: string, now: string) {
    const res = await this.q(`SELECT * FROM snoozes WHERE email = $1 AND until > $2 ORDER BY item_id`, [email, now]);
    return res.rows.map((r: any) => ({ email: r.email as string, itemId: r.item_id as string, until: new Date(r.until).toISOString() }));
  }
  async listAnnouncementAcks(ids: string[]) {
    if (!ids.length) return [];
    const res = await this.q(`SELECT a.announcement_id, a.email FROM announcement_acks a LEFT JOIN employees e ON e.email = a.email
       WHERE a.announcement_id = ANY($1) AND e.left_on IS NULL ORDER BY a.at`, [ids]);
    return res.rows.map((r: any) => ({ id: r.announcement_id as string, email: r.email as string }));
  }
  async editAnnouncement(id: string, patch: { title: string; body: string; editedAt: string }, resetAcks: boolean) {
    const res = await this.q(`UPDATE announcements SET title = $2, body = $3, edited_at = $4 WHERE id = $1 RETURNING *`, [id, patch.title, patch.body, patch.editedAt]);
    if (!res.rows[0]) return null;
    if (resetAcks) await this.q(`DELETE FROM announcement_acks WHERE announcement_id = $1`, [id]);
    return announcement(res.rows[0]);
  }
  async addPublishNudge(row: PublishNudgeRow) {
    const res = await this.q(`INSERT INTO publish_nudges (kind, item_id, date, by_email, at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [row.kind, row.itemId, row.date, row.by, row.at]);
    return (res.rowCount ?? 0) > 0;
  }
  async addAudit(row: AuditRow) {
    await this.q(`INSERT INTO audit_log (id, at, by_email, kind, about_email, what, from_value, to_value, note, link) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [row.id, row.at, row.by, row.kind, row.about, row.what, row.from, row.to, row.note, row.link]);
  }
  async listAudit(since: string, limit: number) {
    const res = await this.q(`SELECT * FROM audit_log WHERE at >= $1 ORDER BY at DESC, id DESC LIMIT $2`, [since, limit]);
    return res.rows.map((r: any): AuditRow => ({ id: r.id, at: iso(r.at), by: r.by_email, kind: r.kind, about: r.about_email ?? null, what: r.what, from: r.from_value, to: r.to_value, note: r.note, link: r.link }));
  }
  async listPublishNudges(sinceDate: string) {
    const res = await this.q(`SELECT * FROM publish_nudges WHERE date >= $1 ORDER BY at`, [sinceDate]);
    return res.rows.map((r: any): PublishNudgeRow => ({ kind: r.kind, itemId: r.item_id, date: r.date, by: r.by_email, at: iso(r.at) }));
  }
  async setFeedSeenAt(email: string, at: string) {
    await this.q(`UPDATE employees SET feed_seen_at = $2 WHERE email = $1 AND (feed_seen_at IS NULL OR feed_seen_at < $2)`, [email, at]);
  }
  async upsertEmployee(row: EmployeeRow) {
    const res = await this.q(
      // role is set only on insert — a re-sign-in must never reset someone's granted role.
      // role and joined_on are set only on insert — a re-sign-in must never reset either.
      `INSERT INTO employees (email, name, picture, role, joined_on, created_at, last_seen_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (email) DO UPDATE SET name = $2, picture = $3, last_seen_at = $7 RETURNING *`,
      [row.email, row.name, row.picture, row.role, row.joinedOn, row.createdAt, row.lastSeenAt],
    );
    return employee(res.rows[0]);
  }
  async setLeftOn(email: string, leftOn: string | null) {
    const res = await this.q(`UPDATE employees SET left_on = $2 WHERE email = $1`, [email, leftOn]);
    return (res.rowCount ?? 0) > 0;
  }
  async getCalendarToken(email: string) {
    const res = await this.q(`SELECT * FROM calendar_tokens WHERE email = $1`, [email]);
    return res.rows[0] ? calendarToken(res.rows[0]) : null;
  }
  async saveCalendarToken(row: CalendarTokenRow) {
    await this.q(
      `INSERT INTO calendar_tokens (email, ciphertext, iv, tag, kid, scope, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (email) DO UPDATE SET ciphertext = $2, iv = $3, tag = $4, kid = $5, scope = $6, created_at = $7`,
      [row.email, row.ciphertext, row.iv, row.tag, row.kid, row.scope, row.createdAt],
    );
  }
  async deleteCalendarToken(email: string) {
    const res = await this.q(`DELETE FROM calendar_tokens WHERE email = $1`, [email]);
    return (res.rowCount ?? 0) > 0;
  }
  async listCalendarTokens() {
    const res = await this.q(`SELECT * FROM calendar_tokens ORDER BY created_at, email`);
    return res.rows.map(calendarToken);
  }
  async getEventInvite(eventId: string) {
    const res = await this.q(`SELECT * FROM event_invites WHERE event_id = $1`, [eventId]);
    return res.rows[0] ? eventInvite(res.rows[0]) : null;
  }
  async setEventInvite(row: EventInviteRow) {
    await this.q(
      `INSERT INTO event_invites (event_id, owner, google_id, generation, state, error, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (event_id) DO UPDATE SET owner = $2, google_id = $3, generation = $4, state = $5, error = $6, updated_at = $7`,
      [row.eventId, row.owner, row.googleId, row.generation, row.state, row.error, row.updatedAt],
    );
  }
  async deleteEventInvite(eventId: string) {
    const res = await this.q(`DELETE FROM event_invites WHERE event_id = $1`, [eventId]);
    return (res.rowCount ?? 0) > 0;
  }
  async listEventInvites() {
    const res = await this.q(`SELECT * FROM event_invites`);
    return res.rows.map(eventInvite);
  }
  async setRole(email: string, role: Role) {
    const res = await this.q(`UPDATE employees SET role = $2 WHERE email = $1`, [email, role]);
    return (res.rowCount ?? 0) > 0;
  }
  async setJoinedOn(email: string, joinedOn: string | null) {
    const res = await this.q(`UPDATE employees SET joined_on = $2 WHERE email = $1`, [email, joinedOn]);
    return (res.rowCount ?? 0) > 0;
  }
  async setStepsOffset(email: string, days: number) {
    const res = await this.q(`UPDATE employees SET steps_offset = $2 WHERE email = $1`, [email, days]);
    return (res.rowCount ?? 0) > 0;
  }
  async setSteps(row: StepsRow) {
    const res = await this.q(
      `INSERT INTO steps (id, email, date, hit, steps, created_at) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (email, date) DO UPDATE SET hit = $4, steps = $5 RETURNING *`,
      [row.id, row.email, row.date, row.hit, row.steps, row.createdAt],
    );
    return steps(res.rows[0]);
  }
  async addSteps(email: string, date: string, add: number) {
    const res = await this.q(
      `INSERT INTO steps (id, email, date, hit, steps, created_at) VALUES ($1,$2,$3,$4::int >= $5::int,LEAST($4, 200000),now())
       ON CONFLICT (email, date) DO UPDATE SET steps = LEAST(COALESCE(steps.steps, 0) + $4, 200000), hit = steps.hit OR LEAST(COALESCE(steps.steps, 0) + $4, 200000) >= $5
       RETURNING steps, hit`,
      [crypto.randomUUID(), email, date, add, STEP_GOAL],
    );
    return { steps: Number(res.rows[0].steps), hit: !!res.rows[0].hit };
  }
  async listSteps() {
    const res = await this.q(`SELECT * FROM steps ORDER BY date DESC`);
    return res.rows.map(steps);
  }
  async listStepsByEmail(email: string, limit: number) {
    const res = await this.q(`SELECT * FROM steps WHERE email = $1 ORDER BY date DESC LIMIT $2`, [email, limit]);
    return res.rows.map(steps);
  }
  async setLeaveBalance(row: LeaveBalanceRow) {
    const a = row.available;
    const res = await this.q(
      `INSERT INTO leave_balances (email, year, cl, sl, el, fl, as_of, updated_by, reconciled_request_ids) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
       ON CONFLICT (email, year) DO UPDATE SET cl = $3, sl = $4, el = $5, fl = $6, as_of = $7, updated_by = $8, reconciled_request_ids=$9::jsonb RETURNING *`,
      [row.email, row.year, a.cl ?? null, a.sl ?? null, a.el ?? null, a.fl ?? null, row.asOf, row.updatedBy, row.reconciledRequestIds === undefined ? null : JSON.stringify(row.reconciledRequestIds)],
    );
    return leaveBalance(res.rows[0]);
  }
  async listLeaveBalances(year: number) {
    const res = await this.q(`SELECT * FROM leave_balances WHERE year = $1`, [year]);
    return res.rows.map(leaveBalance);
  }
  async savePushSubscription(row: PushSubscriptionRow) {
    const res = await this.q(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, email, created_at, session_ref, session_expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = $2, auth = $3, email = $4, session_ref=$6, session_expires_at=$7 RETURNING *`,
      [row.endpoint, row.p256dh, row.auth, row.email, row.createdAt, row.sessionRef ?? null, row.sessionExpiresAt ?? null],
    );
    return pushSubscription(res.rows[0]);
  }
  async deletePushSubscription(endpoint: string) {
    const res = await this.q(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [endpoint]);
    return (res.rowCount ?? 0) > 0;
  }
  async revokePushSession(ref: string) { await this.q(`DELETE FROM push_subscriptions WHERE session_ref=$1`, [ref]); }
  async listPushSubscriptions(email?: string) {
    const res = email
      ? await this.q(`SELECT * FROM push_subscriptions WHERE email = $1`, [email])
      : await this.q(`SELECT * FROM push_subscriptions`);
    return res.rows.map(pushSubscription);
  }
  async getEmployee(email: string) {
    const res = await this.q(`SELECT * FROM employees WHERE email = $1`, [email]);
    return res.rows[0] ? employee(res.rows[0]) : null;
  }
  async listEmployees() {
    const res = await this.q(`SELECT * FROM employees ORDER BY name, email`);
    return res.rows.map(employee);
  }
  async addAway(row: AwayRow) {
    const res = await this.q(
      `INSERT INTO away (id, email, type, leave_type, half_day, days, start_date, end_date, reason, status, submitter_ref, decided_by, decided_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      // prettier-ignore
      [row.id, row.email, row.type, row.leaveType, row.halfDay, row.days, row.startDate, row.endDate, row.reason, row.status, row.submitterRef, row.decidedBy, row.decidedAt, row.createdAt],
    );
    return away(res.rows[0]);
  }
  async getAway(id: string) { const res = await this.q(`SELECT * FROM away WHERE id=$1`, [id]); return res.rows[0] ? away(res.rows[0]) : null; }
  async listPendingAway() { const res = await this.q(`SELECT * FROM away WHERE status='pending' ORDER BY created_at DESC`); return res.rows.map(away); }
  async setAwayStatus(id: string, status: AwayStatus, decidedBy: string | null, decidedAt: string, expected: AwayStatus, note?: string) {
    const res = await this.q(`UPDATE away SET status = $2, decided_by = $3, decided_at = $4, decision_note = COALESCE($6, decision_note) WHERE id = $1 AND status=$5`, [
      id,
      status,
      decidedBy,
      decidedAt,
      expected,
      note ?? null,
    ]);
    return (res.rowCount ?? 0) > 0;
  }
  async listAway(limit: number) {
    const res = await this.q(`SELECT * FROM away ORDER BY created_at DESC LIMIT $1`, [limit]);
    return res.rows.map(away);
  }
  async listAwayByRef(ref: string, limit: number) {
    const res = await this.q(`SELECT * FROM away WHERE submitter_ref = $1 ORDER BY created_at DESC LIMIT $2`, [ref, limit]);
    return res.rows.map(away);
  }
  async listAwayByEmail(email: string, limit: number) {
    const res = await this.q(`SELECT * FROM away WHERE email = $1 ORDER BY created_at DESC LIMIT $2`, [email, limit]);
    return res.rows.map(away);
  }
  async addEvent(row: EventRow) {
    const res = await this.q(
      `INSERT INTO events (id, title, body, category, starts_at, ends_at, location, created_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [row.id, row.title, row.body, row.category, row.startsAt, row.endsAt ?? null, row.location, row.createdBy, row.createdAt],
    );
    return event(res.rows[0]);
  }
  async getEvent(rid: string) {
    const res = await this.q(`SELECT * FROM events WHERE id = $1`, [rid]);
    return res.rows[0] ? event(res.rows[0]) : null;
  }
  async updateEvent(rid: string, expected: string, patch: Pick<EventRow,"title"|"body"|"category"|"startsAt"|"endsAt"|"location"> & {cancelledAt?:string}, updatedAt:string) {
    const res=await this.q(`UPDATE events SET title=$3,body=$4,category=$5,starts_at=$6,location=$7,updated_at=$8,cancelled_at=COALESCE($9::timestamptz,cancelled_at),ends_at=$10 WHERE id=$1 AND COALESCE(updated_at,created_at)=$2::timestamptz RETURNING *`,[rid,expected,patch.title,patch.body,patch.category,patch.startsAt,patch.location,updatedAt,patch.cancelledAt??null,patch.endsAt??null]);
    return res.rows[0]?event(res.rows[0]):null;
  }
  async deleteEvent(rid: string, expected?:string) {
    const res = expected ? await this.q(`DELETE FROM events WHERE id = $1 AND COALESCE(updated_at,created_at)=$2::timestamptz`, [rid,expected]) : await this.q(`DELETE FROM events WHERE id = $1`, [rid]);
    return (res.rowCount ?? 0) > 0;
  }
  async listEvents(fromIso: string, limit: number) {
    const res = await this.q(`SELECT * FROM events WHERE starts_at >= $1 ORDER BY starts_at ASC LIMIT $2`, [fromIso, limit]);
    return res.rows.map(event);
  }
  async setRsvp(eventId: string, ref: string, email: string | null, going: boolean | null) {
    await this.init();
    const client = await this.db().connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`rsvp:${eventId}:${email ?? ref}`]);
      const active=await client.query(`SELECT id,cancelled_at FROM events WHERE id=$1 FOR UPDATE`,[eventId]);
      if(!active.rows[0]||active.rows[0].cancelled_at){await client.query("COMMIT");return false;}
      // One answer per person: drop this person's answers from other devices.
      if (email) await client.query(`DELETE FROM event_rsvps WHERE event_id=$1 AND email=$2 AND submitter_ref<>$3`, [eventId,email,ref]);
      if (going === null) await client.query(`DELETE FROM event_rsvps WHERE event_id=$1 AND submitter_ref=$2`, [eventId,ref]);
      else await client.query(`INSERT INTO event_rsvps (event_id, submitter_ref, email, going, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (event_id,submitter_ref) DO UPDATE SET email=EXCLUDED.email, going=EXCLUDED.going`, [eventId,ref,email,going,new Date().toISOString()]);
      await client.query("COMMIT");return true;
    } catch(error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
  async listRsvps(eventId: string) {
    return this.listRsvpsFor([eventId]);
  }
  async listRsvpsFor(eventIds: string[]) {
    if (eventIds.length === 0) return [];
    const res = await this.q(`SELECT * FROM event_rsvps WHERE event_id = ANY($1) ORDER BY created_at, submitter_ref`, [eventIds]);
    return res.rows.map((r: any) => ({
      eventId: r.event_id,
      submitterRef: r.submitter_ref,
      email: r.email,
      going: r.going !== false,
      createdAt: r.created_at?.toISOString?.() ?? r.created_at,
    }));
  }
  async rsvpCounts(eventIds: string[]) {
    if (eventIds.length === 0) return {};
    const res = await this.q(
      `SELECT event_id, COUNT(DISTINCT COALESCE(email, submitter_ref))::int AS n FROM event_rsvps WHERE event_id = ANY($1) AND going GROUP BY event_id`,
      [eventIds],
    );
    return Object.fromEntries(res.rows.map((r: any) => [r.event_id, r.n]));
  }
  async myRsvpEventIds(ref: string, email?: string) {
    const res = await this.q(`SELECT DISTINCT event_id FROM event_rsvps WHERE going AND (submitter_ref = $1 OR email=$2)`, [ref, email ?? null]);
    return res.rows.map((r: any) => r.event_id);
  }
}

export const pgStore = new PgStore();
