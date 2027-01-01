import { validDate } from "@/lib/time";
import { attendanceLocation, isCheckedOut } from "@/lib/presence";
import { NextRequest, NextResponse } from "next/server";
import { USER_COOKIE, verifyUserSession } from "@/lib/auth";
import { currentActor, isAdmin } from "@/lib/admin";
import { adminEmails } from "@/lib/config";
import { enforce } from "@/lib/guard";
import { firstName } from "@/lib/format";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { validOfficeDays } from "@/lib/office-days";
import { store } from "@/lib/store";
import { auditName, recordAudit } from "@/lib/audit";
import { refreshGuests, retireCalendar } from "@/lib/calendar";
import { todayIST } from "@/lib/time";
import type { Role } from "@/lib/types";

// The office directory: everyone who's signed in, plus who's physically/virtually
// in today. Presence shows names and broad tags, with work emails only for directory
// employees. Raw coordinates are never returned.
// Admins only: who's in, since when and where. Members see colleagues in the office on Home,
// as first names (from /api/days).
export async function GET(req: NextRequest) {
  if (!verifyUserSession(req.cookies.get(USER_COOKIE)?.value) || !(await isAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [employees, dayRows] = await Promise.all([store.listEmployees(), store.listAttendance(todayIST())]);
  const byEmail = new Map(employees.map((e) => [e.email, e]));

  const present = new Map<string, { name: string; email?: string; since: string; where: string }>();
  for (const s of dayRows) {
    if (isCheckedOut(s) || present.has(s.email)) continue;
    present.set(s.email, {
      name: byEmail.get(s.email)?.name || firstName(s.email) || s.email,
      // The email is attached only when it's already public via the directory — a check-in
      // from someone who never signed in must not expose it through presence.
      email: byEmail.has(s.email) ? s.email : undefined,
      since: s.checkInAt,
      where: attendanceLocation(s),
    });
  }

  return NextResponse.json({
    people: employees.map((e) => ({ name: e.name, email: e.email, picture: e.picture, role: e.role, since: e.createdAt })),
    inToday: [...present.values()].sort((a, b) => a.since.localeCompare(b.since)),
  });
}

// Admins set joining dates, steps offsets and roles. Any admin can promote or demote a member,
// except admins listed in ADMIN_EMAILS (changed only there, so the org can't lose every admin)
// and themselves (so nobody locks themselves out by accident).
export async function PATCH(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;

  const body = await readJSON(req);
  const email = str(body?.email).trim().toLowerCase();
  if (!email) return badRequest("Invalid role update");

  const target = await store.getEmployee(email);
  if (!target) return NextResponse.json({ error: "Person not found" }, { status: 404 });
  const actor = (await currentActor())!;
  const name = await auditName(email);
  const link = `/admin/people?person=${encodeURIComponent(email)}`;

  // Birthdays: an admin-entered date (day and month only) is the fallback when Zoho People has
  // none, and whether it shows on the Feed (it does unless hidden).
  if (body?.birthday !== undefined || body?.hideBirthday !== undefined) {
    if (body.birthday !== undefined) {
      const birthday = body.birthday === null ? null : str(body.birthday);
      const valid = birthday === null || (/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(birthday) && new Date(`2024-${birthday}T00:00:00Z`).toISOString().slice(5, 10) === birthday);
      if (!valid) return badRequest("Give the birthday as day and month");
      await store.setBirthday(email, birthday);
    }
    if (body.hideBirthday !== undefined) {
      if (typeof body.hideBirthday !== "boolean") return badRequest("Say whether to show the birthday");
      await store.setBirthdayHidden(email, body.hideBirthday);
    }
    return NextResponse.json({ ok: true });
  }

  // Marked as left (or back): no more invites, taken off upcoming ones, and an admin's Google
  // Calendar connection is handed over and revoked.
  if (body?.left !== undefined) {
    if (typeof body.left !== "boolean") return badRequest("Say whether they've left");
    if (body.left && adminEmails().includes(email)) return NextResponse.json({ error: "Set in ADMIN_EMAILS — change it there" }, { status: 403 });
    if (email === actor.email.toLowerCase()) return NextResponse.json({ error: "You can't mark yourself as left" }, { status: 403 });
    await store.setLeftOn(email, body.left ? todayIST() : null);
    if (body.left !== !!target.leftOn) {
      await recordAudit(actor.email, body.left
        ? { kind: "left", about: email, what: `marked ${name} as left`, from: "Active", to: `Left · last day ${todayIST()}`, note: "They can’t sign in any more. Their history stays.", link }
        : { kind: "left", about: email, what: `marked ${name} as back`, from: "Left", to: "Active", link });
    }
    if (body.left) await retireCalendar(email).catch(() => {});
    await refreshGuests().catch(() => {});
    return NextResponse.json({ ok: true });
  }

  // Days hit in the pre-app spreadsheet — an admin copies the Total Days column over.
  if (body?.stepsOffset !== undefined) {
    const days = Number(body.stepsOffset);
    if (!Number.isInteger(days) || days < 0 || days > 10_000) return badRequest("Enter whole days");
    await store.setStepsOffset(email, days);
    return NextResponse.json({ ok: true });
  }

  // No 8-office-day target for this person (e.g. fully remote).
  if (body?.officeExempt !== undefined) {
    if (typeof body.officeExempt !== "boolean") return badRequest("Say whether they're exempt");
    await store.setOfficeExempt(email, body.officeExempt);
    if (body.officeExempt !== !!target.officeExempt) {
      await recordAudit(actor.email, { kind: "exempt", about: email, what: body.officeExempt ? `made ${name} exempt from attendance` : `ended ${name}’s attendance exemption`, from: body.officeExempt ? "Not exempt" : "Exempt", to: body.officeExempt ? "Exempt" : "Not exempt", link });
    }
    return NextResponse.json({ ok: true });
  }

  // Usual office weekdays, Monday = 0.
  if (body?.officeDays !== undefined) {
    if (!validOfficeDays(body.officeDays)) return badRequest("Pick valid office days from Monday to Sunday");
    await store.setOfficeDays(email, body.officeDays);
    return NextResponse.json({ ok: true });
  }

  // Joining date drives Earned Leave accrual and Flexible Leave pro-rating; "" clears it.
  if (body?.joinedOn !== undefined) {
    const joinedOn = str(body.joinedOn).trim();
    if (joinedOn && !validDate(joinedOn)) return badRequest("Pick a valid joining date");
    await store.setJoinedOn(email, joinedOn || null);
    return NextResponse.json({ ok: true });
  }

  const role = body?.role as Role;
  if (role !== "admin" && role !== "member") return badRequest("Invalid role update");
  if (adminEmails().includes(email)) return NextResponse.json({ error: "Set in ADMIN_EMAILS — change it there" }, { status: 403 });
  if (email === actor.email.toLowerCase()) return NextResponse.json({ error: "You can't change your own role" }, { status: 403 });

  await store.setRole(email, role);
  if (role !== target.role) {
    await recordAudit(actor.email, { kind: "role", about: email, what: role === "admin" ? `made ${name} an admin` : `changed ${name}’s role`, from: target.role === "admin" ? "Admin" : "Member", to: role === "admin" ? "Admin" : "Member", note: role === "admin" ? "Can now see and act on every admin page" : "", link });
  }
  // No longer an admin: their invites move to another admin and their Google grant is revoked.
  if (role === "member") await retireCalendar(email).catch(() => {});
  return NextResponse.json({ ok: true });
}
