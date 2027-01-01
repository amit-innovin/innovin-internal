import { leaveHref } from "@/lib/journey";
import { validDate } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { currentActor, isAdmin, requestActor } from "@/lib/admin";
import { isAllowedEmail } from "@/lib/config";
import { enforce } from "@/lib/guard";
import { fmtShortDate } from "@/lib/format";
import { closedMap } from "@/lib/days";
import { isLeaveType, LEAVE_LABELS, leaveCost, needsApproval, nonWorkingReason } from "@/lib/leave";
import { auditName, recordAudit } from "@/lib/audit";
import { todayIST } from "@/lib/time";
import { sendPush } from "@/lib/push";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { id, store } from "@/lib/store";
import { setSubmitterCookie, submitterIdentity } from "@/lib/submitter";
import { zohoYearHolidays } from "@/lib/zoho-sync";
import type { AwayStatus, AwayType } from "@/lib/types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SPAN_DAYS = 92;

const strip = ({ submitterRef: _r, ...rest }: import("@/lib/types").AwayRow) => rest;

const dayDiff = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

export async function GET(req: NextRequest) {
  const scope = req.nextUrl.searchParams.get("scope");
  if (scope === "mine") {
    const session = await requestActor(req);
    if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
    const rows = await store.listAwayByEmail(session.email, 30);
    return NextResponse.json(rows.map(strip));
  }
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [history, pending] = await Promise.all([store.listAway(100), store.listPendingAway()]);
  const rows = [...pending.filter(needsApproval), ...history.filter(r => r.status !== "pending")];
  return NextResponse.json(rows.map(strip));
}

export async function POST(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const identity = submitterIdentity(req);
  const limited = enforce([
    ["awayDevice", identity.ref],
    ["writeIp", clientIp(req)],
  ]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  // Only the verified session may identify the requester, including direct API calls.
  const email = session.email;
  const type = body.type as AwayType;
  const startDate = str(body.startDate).trim();
  const endDate = str(body.endDate).trim();
  const reason = str(body.reason).trim().slice(0, 500);
  const halfDay = body.halfDay === true;
  // Leave draws from a specific bucket.
  const leaveType = isLeaveType(body.leaveType) ? body.leaveType : null;

  if (!EMAIL.test(email)) return badRequest("Enter a valid email");
  if (!isAllowedEmail(email)) {
    return NextResponse.json({ error: "Use your Innovin email" }, { status: 403 });
  }
  if (type === "wfh") return badRequest("WFH requests are gone — just tap Remote on Home");
  if (type !== "leave") return badRequest("Choose Leave");
  if (!leaveType) return badRequest("Choose a leave type");
  if (!validDate(startDate) || !validDate(endDate)) return badRequest("Pick valid dates");
  if (startDate > endDate) return badRequest("Start date can't be after the end date");
  if (dayDiff(startDate, endDate) > MAX_SPAN_DAYS) return badRequest("Requests can span at most 3 months");
  if (halfDay && (startDate !== endDate || leaveType !== "cl")) {
    return badRequest("Half days apply to a single day of Casual Leave");
  }

  // Working days only: Sundays, 2nd/4th Saturdays and declared holidays cost nothing.
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  const [closed, holStart, holEnd] = await Promise.all([
    closedMap(startDate, endDate),
    zohoYearHolidays(startYear),
    endYear === startYear ? Promise.resolve<Record<string, string>>({}) : zohoYearHolidays(endYear),
  ]);
  const zohoHolidays = endYear === startYear ? holStart : { ...holStart, ...holEnd };
  const days = leaveCost(startDate, endDate, halfDay, closed, zohoHolidays);
  if (days === 0) {
    const reasonWhy = nonWorkingReason(startDate, closed, zohoHolidays);
    return badRequest(reasonWhy ? `${fmtShortDate(`${startDate}T00:00:00`)} is a non-working day (${reasonWhy})` : "That range has no working days");
  }

  const { submitterRef: _r, ...row } = await store.addAway({
    id: id(),
    email,
    type,
    leaveType,
    halfDay,
    days,
    startDate,
    endDate,
    reason,
    status: "pending",
    submitterRef: identity.ref,
    decidedBy: null,
    decidedAt: null,
    createdAt: new Date().toISOString(),
  });
  const res = NextResponse.json(row);
  setSubmitterCookie(res, identity.deviceId);
  return res;
}

const notify = (row: { id: string; type: AwayType; startDate: string; email: string }, title: string, email?: string) =>
  sendPush(
    { title, body: fmtShortDate(`${row.startDate}T00:00:00`), href: leaveHref(), tag: `away-${row.id}` },
    email ?? row.email,
  ).catch(() => {});

// Two kinds of update:
//   approve/reject — admin only.
//   cancel — the verified requester or an admin, never a remembered browser identity.
//   Cancelling is allowed while pending *or* approved, but only before the dates have passed —
//   past leave is history, and rewriting it would corrupt the balances.
export async function PATCH(req: NextRequest) {
  const body = await readJSON(req);
  const rid = str(body?.id);
  const status = body?.status as AwayStatus;
  if (!rid || !["approved", "rejected", "cancelled"].includes(status)) return badRequest("Invalid status update");

  // Decisions are admin-only and checked before the row exists — anonymous callers get the same
  // 401 regardless of whether the id is real.
  if (status !== "cancelled" && !(await isAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const row = await store.getAway(rid);
  if (!row) return NextResponse.json({ error: "Request not found" }, { status: 404 });
  const actor = await currentActor();

  if (status === "cancelled") {
    const session = await requestActor(req);
    const owns = session?.email === row.email;
    if (!owns && !(await isAdmin())) {
      return NextResponse.json({ error: "Not your request" }, { status: 403 });
    }
    if (row.status === "cancelled") return badRequest("Already cancelled");
    if (row.status !== "pending" && row.status !== "approved") return badRequest("This request was already decided");
    if (row.endDate < todayIST()) return badRequest("That time away has already passed");

    // Attribution: self-cancels show plain "Cancelled"; an admin cancelling for someone is named.
    const decidedBy = owns ? null : actor ? actor.name || actor.email : null;
    if (!await store.setAwayStatus(rid, "cancelled", decidedBy, new Date().toISOString(), row.status)) return NextResponse.json({ error: "This request changed. Refresh and try again." }, { status: 409 });

    const what = row.type === "wfh" ? "Work from home" : "Leave";
    if (owns) {
      // An admin approved this and now it's undone — tell the admins so nobody plans around it.
      if (row.status === "approved") {
        const who = session?.name ?? row.email;
        const admins = (await store.listEmployees()).filter((e) => e.role === "admin" && !e.leftOn);
        await Promise.all(admins.map((a) => notify(row, `${who} cancelled their approved ${what.toLowerCase()}`, a.email)));
      }
    } else {
      await notify(row, `Your ${what.toLowerCase()} was cancelled${decidedBy ? ` by ${decidedBy}` : ""}`);
      if (actor?.role === "admin" && actor.email.toLowerCase() !== row.email.toLowerCase()) await auditLeave(actor.email, row, row.status === "approved" ? "Approved" : "Pending", "Cancelled", "cancelled");
    }
    return NextResponse.json({ ok: true });
  }

  // Decisions only come out of pending — a rejected or cancelled request is history, and an
  // approved one that needs undoing goes through cancel, not a re-decision.
  if (row.status !== "pending") return badRequest("This request was already decided");
  if (!needsApproval(row)) return NextResponse.json({ error: "WFH requests no longer need approval" }, { status: 409 });
  // Attribute the decision when the admin is a verified identity; break-glass PIN sessions
  // have nobody to attribute it to.
  const decidedBy = actor?.role === "admin" ? actor.name || actor.email : null;
  // A rejection can carry a short reason the person sees (Admin Review's "Reject…").
  const note = status === "rejected" ? str(body?.note).trim() : "";
  if (note.length > 200) return badRequest("Keep the reason under 200 characters");
  const updated = await store.setAwayStatus(rid, status, decidedBy, new Date().toISOString(), "pending", note);
  if (!updated) return NextResponse.json({ error: "This request changed. Refresh and try again." }, { status: 409 });

  // Tell just that person's devices. Best-effort — the decision is already saved.
  await notify(row, `Leave ${status}${decidedBy ? ` by ${decidedBy}` : ""}`);
  if (actor?.role === "admin" && actor.email.toLowerCase() !== row.email.toLowerCase()) await auditLeave(actor.email, row, "Pending", status === "approved" ? "Approved" : "Rejected", status, note ? `Reason: “${note}”` : row.reason ? `“${row.reason}”` : "");
  return NextResponse.json({ ok: true });
}

// An admin deciding someone else’s request (their own cancels aren’t admin changes).
// "approved Sana N.’s casual leave for 31 Dec" (or "… for 14 Dec – 18 Dec").
async function auditLeave(by: string, row: { email: string; type: AwayType; leaveType: keyof typeof LEAVE_LABELS | null; startDate: string; endDate: string }, from: string, to: string, verb: string, note = "") {
  const name = await auditName(row.email);
  const kind = row.type === "wfh" ? "work from home" : `${row.leaveType ? `${LEAVE_LABELS[row.leaveType].toLowerCase()} ` : ""}leave`;
  const when = row.startDate === row.endDate ? fmtShortDate(row.startDate) : `${fmtShortDate(row.startDate)} – ${fmtShortDate(row.endDate)}`;
  await recordAudit(by, { kind: "leave", about: row.email, what: `${verb} ${name}’s ${kind} for ${when}`, from, to, note, link: `/admin/people?tab=leaves&person=${encodeURIComponent(row.email)}` });
}
