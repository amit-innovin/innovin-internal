"use client";
// Full employee detail panel for Admin › People (sticky panel on desktop, full-screen overlay <1120px).
// Exposes everything each employee sees: live check-in/out & mode, month calendar + Fix a day with times,
// daily check-in/out log, CL/SL/EL/FL balances + Zoho snapshot update + leave requests,
// joining date, usual office days, 10K steps & offset, access switches, and birthday.
import { useEffect, useState } from "react";
import { Check, Footprints, Palmtree, X } from "lucide-react";
import { Avatar } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { isWorkingDay, nonWorkingReason } from "@/lib/leave";
import {
  useAdminPerson, useDecideAway, useFixDay, useSetLeaveBalance, useSetPerson,
  type PersonMonth, type PersonRow,
} from "@/lib/queries";
import { Switch, dayLabel, hhmmIST, timeAMPM, todayIST, useMe, useSnack } from "./ui";

type Kind = "in" | "remote" | "leave" | "closed" | "out" | "none" | "wk";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MAX_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const KIND_LABEL: Record<Kind, string> = { in: "in office", remote: "remote", leave: "leave", closed: "office closed", out: "not in office", none: "nothing marked", wk: "weekend" };
const LEAVE_NAMES: Record<string, string> = { cl: "Casual", sl: "Sick", el: "Earned", fl: "Flexible" };
const SOURCE_LABEL: Record<string, string> = { location: "GPS", wifi: "Office Wi-Fi", self: "Remote self", late: "Added later", admin: "Admin" };
const usual = (p: PersonRow) => (p.exempt ? "Fully remote" : p.schedule === "Not set" ? "Usual days not set" : `Usually ${p.schedule.replace(/ \+ /g, ", ")}`);
const weekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

export function kindOf(d: PersonMonth["days"][number], today: string): Kind {
  if (d.mode === "office") return "in";
  if (d.mode === "remote") return "remote";
  if (d.mode === "leave") return "leave";
  if (!d.working) return weekend(d.date) ? "wk" : "closed";
  return d.date <= today ? "out" : "none";
}

const yesterday = (today: string) => new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
function lastWeekday(today: string) {
  const d = new Date(`${today}T00:00:00Z`);
  let tries = 0;
  do { d.setUTCDate(d.getUTCDate() - 1); tries += 1; } while (!isWorkingDay(d.toISOString().slice(0, 10)) && tries < 30);
  return d.toISOString().slice(0, 10);
}

export function PersonPanel({ person, month, onClose }: { person: PersonRow; month: string; onClose: () => void }) {
  const detail = useAdminPerson(person.email, month);
  const setPerson = useSetPerson();
  const setLeaveBal = useSetLeaveBalance();
  const decideAway = useDecideAway();
  const snack = useSnack();
  const me = useMe();
  const today = todayIST();
  const [fix, setFix] = useState<{ date: string; where: "in" | "remote" | "out" | ""; inTime?: string; outTime?: string } | null>(null);
  const [editSnap, setEditSnap] = useState(false);

  const days = detail.data?.days ?? [];
  const emp = detail.data?.employee;
  const leave = detail.data?.leave;
  const steps = detail.data?.steps;
  const zohoProfile = detail.data?.zohoProfile;
  const zohoAttendance = detail.data?.zohoAttendance ?? [];
  const zohoMeta = [zohoProfile?.employeeCode, zohoProfile?.designation, zohoProfile?.department].filter(Boolean).join(" · ");
  const lead = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const monthName = MONTHS[Number(month.slice(5)) - 1];
  const isSelf = person.email === me.toLowerCase();
  const act = (input: Parameters<typeof setPerson.mutate>[0], ok: string) =>
    setPerson.mutate(input, { onSuccess: () => snack(ok), onError: (e) => snack(e.message) });

  // Birthday state
  const [bdD, setBdD] = useState(person.birthday ? String(Number(person.birthday.slice(3))) : "");
  const [bdM, setBdM] = useState(person.birthday ? String(Number(person.birthday.slice(0, 2))) : "");
  // Birthdays show unless hidden. Zoho People's date wins; the admin date is only a fallback.
  const zohoBirthday = zohoProfile?.birthday ?? null;
  const [confirmLeft, setConfirmLeft] = useState(false);
  const savedD = person.birthday ? String(Number(person.birthday.slice(3))) : "", savedM = person.birthday ? String(Number(person.birthday.slice(0, 2))) : "";
  const bdBad = !!bdD && !!bdM && Number(bdD) > MAX_DAY[Number(bdM) - 1];
  const bdHalf = !!bdD !== !!bdM;
  const bdChanged = bdD !== savedD || bdM !== savedM;

  // Joining date, usual office days, and steps offset
  const [joinedOn, setJoinedOn] = useState(person.joinedOn ?? "");
  const [officeDays, setOfficeDays] = useState<number[]>(person.officeDays ?? []);
  const [offsetDraft, setOffsetDraft] = useState(String(person.stepsOffset ?? 0));
  useEffect(() => {
    setJoinedOn(emp?.joinedOn ?? person.joinedOn ?? "");
    setOfficeDays(emp?.officeDays ?? person.officeDays ?? []);
    setOffsetDraft(String(emp?.stepsOffset ?? person.stepsOffset ?? 0));
    setConfirmLeft(false);
  }, [emp?.joinedOn, emp?.officeDays, emp?.stepsOffset, person.email, person.joinedOn, person.officeDays, person.stepsOffset]);

  // Zoho snapshot draft
  const [snapDraft, setSnapDraft] = useState({ cl: "", sl: "", el: "", fl: "" });
  useEffect(() => {
    if (!leave?.snapshotAvailable) return;
    setSnapDraft({
      cl: leave.snapshotAvailable.cl !== undefined ? String(leave.snapshotAvailable.cl) : "",
      sl: leave.snapshotAvailable.sl !== undefined ? String(leave.snapshotAvailable.sl) : "",
      el: leave.snapshotAvailable.el !== undefined ? String(leave.snapshotAvailable.el) : "",
      fl: leave.snapshotAvailable.fl !== undefined ? String(leave.snapshotAvailable.fl) : "",
    });
  }, [leave?.snapshotAvailable]);

  const officeDaysChanged = [...officeDays].sort().join(",") !== [...(emp?.officeDays ?? person.officeDays ?? [])].sort().join(",");
  const joinedChanged = joinedOn !== (emp?.joinedOn ?? person.joinedOn ?? "");
  const parsedOffset = Number(offsetDraft);
  const offsetValid = offsetDraft !== "" && Number.isInteger(parsedOffset) && parsedOffset >= 0 && parsedOffset <= 10_000;
  const offsetChanged = offsetValid && parsedOffset !== (emp?.stepsOffset ?? person.stepsOffset ?? 0);

  const attendanceLog = [...days]
    .filter((d) => d.mode === "office" || d.mode === "remote")
    .reverse();

  const liveLine = person.today === "office" || person.today === "remote"
    ? `${person.today === "office" ? "In office" : "Remote"} · ${person.markedAt ? `In ${timeAMPM(person.markedAt)}` : "Checked in"}${person.checkOutAt ? ` – Out ${timeAMPM(person.checkOutAt)}` : " · Active now"}${person.source ? ` (${SOURCE_LABEL[person.source] ?? person.source})` : ""}`
    : person.today === "leave"
      ? `On leave · ${person.leaveType ? person.leaveType.toUpperCase() : "Leave"}`
      : "Not checked in today";

  const saveSnapshot = () => {
    const available: Partial<Record<"cl" | "sl" | "el" | "fl", number>> = {};
    for (const k of ["cl", "sl", "el", "fl"] as const) {
      if (snapDraft[k].trim() !== "") available[k] = Number(snapDraft[k]);
    }
    setLeaveBal.mutate({ email: person.email, available, reconciledRequestIds: leave?.reconciledRequestIds ?? [] }, {
      onSuccess: () => { setEditSnap(false); snack("Zoho balance snapshot saved"); },
      onError: (e) => snack(e.message),
    });
  };

  return (
    <section aria-labelledby="pp-h" className="m3a-panel">
      <div className="m3a-panel-body">
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <Avatar name={person.name} size={48} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <h2 id="pp-h" style={{ margin: 0, fontSize: 22, lineHeight: "28px", fontWeight: 700 }}>{person.name}</h2>
            {person.role === "admin" && <span className="m3a-tag" style={{ background: "#CAE6FF", color: "#001E30" }}>Admin</span>}
            {person.left && <span className="m3a-tag" style={{ background: "#FFDAD6", color: "#410002" }}>Left</span>}
          </div>
          <span className="m3-small" style={{ overflowWrap: "anywhere", display: "block" }}>{person.email}</span>
          {zohoMeta && <span className="m3-small" style={{ display: "block" }}>{zohoMeta}</span>}
          <span className="m3-small" style={{ display: "block" }}>{usual(person)} · {(emp?.joinedOn ?? person.joinedOn) ? `Joined ${dayLabel((emp?.joinedOn ?? person.joinedOn)!)}` : "Joining date not set"}</span>
        </div>
        <button type="button" onClick={onClose} aria-label={`Close ${person.name}`} style={{ flex: "none", width: 44, height: 44, borderRadius: 22, border: 0, background: "transparent", color: "#41474D", display: "grid", placeItems: "center", padding: 0, cursor: "pointer" }}><X size={22} strokeWidth={2} aria-hidden="true" /></button>
      </div>

      {/* Live today status banner */}
      <div className="m3a-subcard" style={{ display: "flex", flexDirection: "column", gap: 6, background: person.today === "office" ? "#F0F8F3" : person.today === "remote" ? "#F0F6FC" : person.today === "leave" ? "#F7F3FC" : "#F8FAFD" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, fontSize: 14 }}>{liveLine}</span>
        </div>
        {detail.data && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span className="m3a-tag" style={{ background: "#FFFFFF", border: "1px solid #DDE2E9", color: "var(--m3-primary)" }}>
              {detail.data.summary.office}{detail.data.summary.target !== null ? `/${detail.data.summary.target}` : ""} office days
            </span>
            <span className="m3a-tag" style={{ background: "#FFFFFF", border: "1px solid #DDE2E9", color: "#0C1D29" }}>{detail.data.summary.remote} remote</span>
            <span className="m3a-tag" style={{ background: "#FFFFFF", border: "1px solid #DDE2E9", color: "var(--m3-tertiary)" }}>{detail.data.summary.leave} leave</span>
          </div>
        )}
      </div>

      {/* Calendar */}
      <section aria-labelledby="cal-h" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <h3 id="cal-h" className="m3-title">{monthName} attendance</h3>
          <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 34, padding: "0 12px", fontSize: 13 }} onClick={() => setFix({ date: "", where: "" })}>Fix a day</button>
        </div>
        <div className="m3a-cal" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => <span key={d} className="m3-small" style={{ fontWeight: i < 5 ? 600 : 400 }}>{d}</span>)}</div>
        <div className="m3a-cal">
          {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
          {days.map((d) => {
            const k = kindOf(d, today);
            const n = Number(d.date.slice(8));
            const fixable = d.date <= today && (k === "in" || k === "remote" || k === "out");
            const timeHint = d.checkInAt ? ` · ${timeAMPM(d.checkInAt)}${d.checkOutAt ? ` – ${timeAMPM(d.checkOutAt)}` : ""}` : "";
            const aria = `${n} ${monthName}, ${KIND_LABEL[k]}${d.date === today ? ", today" : ""}${timeHint}`;
            return fixable
              ? <button key={d.date} type="button" className="m3a-cell" data-k={k} data-today={d.date === today ? "" : undefined} title={aria} aria-label={`${aria}. Fix this day`}
                onClick={() => setFix({
                  date: d.date,
                  where: k === "in" ? "in" : k === "remote" ? "remote" : "out",
                  inTime: d.checkInAt ? hhmmIST(d.checkInAt) : "",
                  outTime: d.checkOutAt ? hhmmIST(d.checkOutAt) : "",
                })}>{n}</button>
              : <span key={d.date} className="m3a-cell" data-k={k} data-today={d.date === today ? "" : undefined} title={aria} style={d.planned && k === "none" ? { border: "2px solid var(--m3-primary)", color: "var(--m3-primary)" } : undefined}><span aria-hidden="true">{n}</span><span className="vh">{aria}</span></span>;
          })}
        </div>
        {detail.isPending ? <span className="m3-small">Loading the month…</span> : detail.isError && (
          <div role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span className="m3-small" style={{ color: "var(--m3-error)" }}>{detail.error.message}</span>
            <button type="button" className="m3-btn m3-btn-text" onClick={() => detail.refetch()}>Try again</button>
          </div>
        )}
        <div className="m3-small" style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px" }}>
          <span className="m3a-key"><i style={{ background: "#006493" }} />In office</span>
          <span className="m3a-key"><i style={{ background: "#D3E5F5", border: "1px solid #6BA2C8" }} />Remote</span>
          <span className="m3a-key"><i style={{ background: "#EBDCFF", border: "1px solid #7D5BA6" }} />Leave</span>
          <span className="m3a-key"><i style={{ background: "#E5E8EE", border: "1px dashed #71787E" }} />Closed</span>
          <span className="m3a-key"><i style={{ border: "1px solid #C1C7CE" }} />Not in</span>
        </div>
      </section>

      {/* Check-in & Check-out Log */}
      <section aria-label="Check-in and check-out log" className="m3a-subcard" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="m3a-lbl">Check-in &amp; check-out log ({monthName})</span>
          <span className="m3-small">{attendanceLog.length} {attendanceLog.length === 1 ? "day" : "days"}</span>
        </div>
        {attendanceLog.length > 0 ? (
          <ul className="m3a-list" style={{ margin: "0 -16px -8px" }}>
            {attendanceLog.slice(0, 12).map((d) => (
              <li key={d.date} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 16px" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{dayLabel(d.date)} · {d.mode === "office" ? "Office" : "Remote"}</div>
                  <div className="m3-small">{d.source ? (SOURCE_LABEL[d.source] ?? d.source) : ""}</div>
                </div>
                <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)", whiteSpace: "nowrap" }}>
                  {d.checkInAt ? timeAMPM(d.checkInAt) : "–"}{d.checkOutAt ? ` – ${timeAMPM(d.checkOutAt)}` : d.date === today ? " · Active" : " · No check-out"}
                </span>
              </li>
            ))}
          </ul>
        ) : <span className="m3-small">No check-ins recorded in {monthName}.</span>}
        {!!detail.data?.changes.length && (
          <div className="m3a-topline" style={{ marginTop: 6, paddingTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="m3a-lbl">Admin edits</span>
            <ul style={{ margin: 0, padding: "0 0 0 18px" }}>
              {detail.data.changes.slice(0, 5).map((c) => (
                <li key={c.id} className="m3-small">{dayLabel(c.date)} → {c.to === "office" ? "In office" : c.to === "remote" ? "Remote" : "Not in office"} · {c.by.split("@")[0]}</li>
              ))}
            </ul>
          </div>
        )}
        {!!zohoAttendance.length && (
          <div className="m3a-topline" style={{ marginTop: 6, paddingTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="m3a-lbl">Zoho People attendance ({zohoAttendance.length})</span>
            <ul style={{ margin: 0, padding: "0 0 0 18px" }}>
              {[...zohoAttendance].reverse().slice(0, 5).map((z) => (
                <li key={z.date} className="m3-small">
                  {dayLabel(z.date)} · {z.status ?? "Logged"}{z.checkIn ? ` · In ${z.checkIn}` : ""}{z.checkOut ? ` – Out ${z.checkOut}` : ""}{z.totalHours ? ` (${z.totalHours})` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Leaves & Zoho Balances */}
      {leave && (
        <section aria-label="Leaves and balances" className="m3a-subcard" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 14 }}>
              <Palmtree size={16} color="var(--m3-tertiary)" aria-hidden="true" />Leaves ({leave.year})
            </span>
            <button type="button" className="m3-btn m3-btn-text" style={{ height: 30, padding: "0 8px", fontSize: 12 }} onClick={() => setEditSnap((s) => !s)}>
              {editSnap ? "Cancel" : "Update snapshot"}
            </button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
            {leave.ledger.map((l) => {
              const live = leave.zoho?.data?.balances.find((z) => z.type === l.type);
              const remaining = live?.remaining ?? l.remaining;
              return (
                <div key={l.type} style={{ background: "#FFFFFF", border: "1px solid #E2E7EF", borderRadius: 12, padding: "8px 10px" }}>
                  <div className="m3-small">{LEAVE_NAMES[l.type] ?? l.type.toUpperCase()} leave</div>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>
                    {remaining ?? "—"} <span className="m3-small" style={{ fontWeight: 500 }}>{live ? "left" : `/ ${l.entitled} left`}</span>
                  </div>
                  <div className="m3-small" style={{ fontSize: 11 }}>
                    {live ? `${live.booked ?? 0} booked in Zoho` : `${l.used} used · ${l.pending} pending`}
                  </div>
                </div>
              );
            })}
            {(leave.zoho?.data?.extraBalances ?? []).map((z) => (
              <div key={z.id} style={{ background: "#FFFFFF", border: "1px solid #E2E7EF", borderRadius: 12, padding: "8px 10px" }}>
                <div className="m3-small">{z.name}</div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{z.remaining ?? "—"} <span className="m3-small" style={{ fontWeight: 500 }}>{z.unit.toLowerCase()}</span></div>
                <div className="m3-small" style={{ fontSize: 11 }}>{z.booked ?? 0} booked in Zoho</div>
              </div>
            ))}
          </div>
          {leave.earned.note && <span className="m3-small">{leave.earned.note}</span>}
          {leave.earned.accrued !== null && leave.earned.canAvail && <span className="m3-small">Earned accrued so far: {leave.earned.accrued} days</span>}
          <span className="m3-small">
            Source: {leave.zoho?.data ? "Zoho People live" : leave.source === "zoho-snapshot" ? "Copied Zoho snapshot" : "App requests"}
            {leave.asOf ? ` · ${dayLabel(leave.asOf.slice(0, 10))}` : ""}
          </span>

          {editSnap && (
            <div className="m3a-topline" style={{ paddingTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="m3a-lbl">Copy Zoho available balances</span>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                {(["cl", "sl", "el", "fl"] as const).map((k) => (
                  <div key={k} className="m3a-fcol">
                    <label htmlFor={`sn-${k}`} className="m3-small">{LEAVE_NAMES[k]} ({k.toUpperCase()})</label>
                    <input id={`sn-${k}`} type="number" step="0.5" min="0" max="365" className="m3a-field" style={{ height: 38 }} value={snapDraft[k]} onChange={(e) => setSnapDraft({ ...snapDraft, [k]: e.target.value })} />
                  </div>
                ))}
              </div>
              <button type="button" className="m3-btn m3-btn-filled" style={{ height: 36, alignSelf: "flex-start" }} disabled={setLeaveBal.isPending} onClick={saveSnapshot}>Save Zoho snapshot</button>
            </div>
          )}

          {(leave.appRequests.length > 0 || leave.zohoApproved.length > 0 || (leave.zohoPending?.length ?? 0) > 0) && (
            <div className="m3a-topline" style={{ paddingTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="m3a-lbl">Leave history</span>
              {leave.appRequests.slice(0, 5).map((r) => (
                <div key={r.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", padding: "4px 0" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{r.leaveType?.toUpperCase() ?? "LEAVE"} · {r.startDate === r.endDate ? dayLabel(r.startDate) : `${dayLabel(r.startDate)} – ${dayLabel(r.endDate)}`} ({r.days}d)</div>
                    {r.reason && <div className="m3-small">{r.reason}</div>}
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <span className="m3a-tag" style={r.status === "approved" ? { background: "#CDEBD6", color: "#0B3D1F" } : r.status === "pending" ? { background: "#FFDDB0", color: "#4A2800" } : { background: "#EBEEF4", color: "#41474D" }}>{r.status}</span>
                    {r.status === "pending" && (
                      <>
                        <button type="button" className="m3-btn m3-btn-tonal" style={{ height: 28, padding: "0 10px", fontSize: 12 }} disabled={decideAway.isPending}
                          onClick={() => decideAway.mutate({ id: r.id, status: "approved" }, { onSuccess: () => snack("Leave approved"), onError: (e) => snack(e.message) })}>Approve</button>
                        <button type="button" className="m3-btn m3-btn-text" style={{ height: 28, padding: "0 8px", fontSize: 12 }} disabled={decideAway.isPending}
                          onClick={() => decideAway.mutate({ id: r.id, status: "rejected" }, { onSuccess: () => snack("Leave rejected"), onError: (e) => snack(e.message) })}>Reject</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
              {(leave.zohoPending ?? []).slice(0, 5).map((z) => (
                <div key={`zp-${z.id}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
                  <span className="m3-small">{z.type} · {z.from === z.to ? dayLabel(z.from) : `${dayLabel(z.from)} – ${dayLabel(z.to)}`} ({z.days}d)</span>
                  <span className="m3a-tag" style={{ background: "#FFDDB0", color: "#4A2800" }}>Zoho pending</span>
                </div>
              ))}
              {leave.zohoApproved.slice(0, 5).map((z) => (
                <div key={z.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
                  <span className="m3-small">{z.type} · {z.from === z.to ? dayLabel(z.from) : `${dayLabel(z.from)} – ${dayLabel(z.to)}`} ({z.days}d)</span>
                  <span className="m3a-tag" style={{ background: "#EBDCFF", color: "#20142F" }}>Zoho</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Profile: Joining date, Usual office days, 10K steps */}
      <section aria-label="Schedule and steps" className="m3a-subcard" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="m3a-fcol">
          <label htmlFor="pp-join" className="m3a-lbl">Joining date</label>
          <div style={{ display: "flex", gap: 8 }}>
            <input id="pp-join" type="date" className="m3a-field" style={{ height: 40, flex: 1 }} value={joinedOn} onChange={(e) => setJoinedOn(e.target.value)} />
            <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 40, padding: "0 14px" }} disabled={!joinedChanged || setPerson.isPending}
              onClick={() => act({ email: person.email, joinedOn }, "Joining date saved")}>Save</button>
          </div>
        </div>

        <div className="m3a-fcol m3a-topline" style={{ paddingTop: 10 }}>
          <span className="m3a-lbl">Usual office days</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {WEEKDAYS.map((lbl, idx) => {
              const on = officeDays.includes(idx);
              return (
                <button key={lbl} type="button" className="m3a-chip" style={{ height: 30, padding: "0 10px", fontSize: 12 }} aria-pressed={on}
                  onClick={() => setOfficeDays(on ? officeDays.filter((x) => x !== idx) : [...officeDays, idx])}>
                  {on && <Check size={12} aria-hidden="true" />}{lbl}
                </button>
              );
            })}
          </div>
          {officeDaysChanged && (
            <button type="button" className="m3-btn m3-btn-filled" style={{ height: 34, alignSelf: "flex-start", marginTop: 4 }} disabled={setPerson.isPending}
              onClick={() => act({ email: person.email, officeDays }, "Usual office days saved")}>Save schedule</button>
          )}
        </div>

        {steps && (
          <div className="m3a-topline" style={{ paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 13 }}>
                <Footprints size={15} color="var(--m3-success)" aria-hidden="true" />10K steps
              </span>
              <span className="m3-small" style={{ fontWeight: 600 }}>{steps.totalDays} days · {steps.streak}d streak · Today: {steps.todaySteps ?? 0}</span>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <label htmlFor="pp-steps" className="m3-small" style={{ whiteSpace: "nowrap" }}>Prior days offset</label>
              <input id="pp-steps" type="number" min="0" max="10000" className="m3a-field" style={{ height: 36, width: 92 }} value={offsetDraft} onChange={(e) => setOffsetDraft(e.target.value)} />
              <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 36, padding: "0 12px" }} disabled={!offsetChanged || setPerson.isPending}
                onClick={() => act({ email: person.email, stepsOffset: parsedOffset }, "Steps offset saved")}>Save</button>
            </div>
            <span className="m3-small">Say hi: {emp?.sayHi ? "On" : "Off"} · Steps league: {emp?.stepsLeague ? "Joined" : "Off"}</span>
          </div>
        )}
      </section>

      {/* Rules and access */}
      <section aria-label="Rules and access" className="m3a-subcard" style={{ padding: 0 }}>
        <div className="m3a-srow" style={{ padding: "8px 16px" }}><span id="ex-l" style={{ flex: 1, fontWeight: 600 }}>Exempt from the 8 days</span>
          <Switch labelledBy="ex-l" on={person.exempt} disabled={setPerson.isPending} onToggle={() => act({ email: person.email, officeExempt: !person.exempt }, person.exempt ? "Exemption removed" : "Marked exempt from the 8 days")} />
        </div>
        <div style={{ height: 1, background: "#E2E7EF", margin: "0 16px" }} />
        <div className="m3a-srow" style={{ padding: "8px 16px" }}>
          <div style={{ flex: 1, minWidth: 0 }}><span id="ad-l" style={{ display: "block", fontWeight: 600 }}>Admin</span>{isSelf && <span className="m3-small">You can&apos;t remove yourself. Ask another admin.</span>}</div>
          <Switch labelledBy="ad-l" on={person.role === "admin"} disabled={isSelf || setPerson.isPending} onToggle={() => act({ email: person.email, role: person.role === "admin" ? "member" : "admin" }, person.role === "admin" ? "Admin removed" : "Made an admin")} />
        </div>
        <div style={{ height: 1, background: "#E2E7EF", margin: "0 16px" }} />
        <div className="m3a-srow" style={{ padding: "8px 16px", flexWrap: "wrap", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}><span id="lf-l" style={{ display: "block", fontWeight: 600 }}>Left the company</span>{person.left && <span className="m3-small">No calendar invites</span>}</div>
          <Switch labelledBy="lf-l" on={person.left || confirmLeft} disabled={isSelf || setPerson.isPending} onToggle={() => {
            if (person.left) act({ email: person.email, left: false }, "Marked as back");
            else setConfirmLeft((v) => !v);
          }} />
          {confirmLeft && !person.left && (
            <div role="group" aria-label="Confirm leaving" style={{ flexBasis: "100%", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", background: "#FFDAD6", color: "#410002", borderRadius: 12, padding: "8px 12px" }}>
              <span style={{ flex: 1, minWidth: 160, fontSize: 13 }}>Remove {person.name}&apos;s access and stop calendar invites?</span>
              <button type="button" className="m3-btn m3-btn-text" style={{ color: "#410002" }} onClick={() => setConfirmLeft(false)}>Cancel</button>
              <button type="button" className="m3-btn m3a-btn-danger" disabled={setPerson.isPending} onClick={() => { setConfirmLeft(false); act({ email: person.email, left: true }, "Marked as left"); }}>Mark as left</button>
            </div>
          )}
        </div>
      </section>

      {/* Birthday */}
      <section aria-labelledby="bd-h" className="m3a-topline" style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 18 }}>
        <h3 id="bd-h" className="m3-title">Birthday</h3>
        {zohoBirthday ? (
          <p className="m3-small" style={{ margin: 0 }}>{Number(zohoBirthday.slice(3))} {MONTHS[Number(zohoBirthday.slice(0, 2)) - 1]} · from Zoho People</p>
        ) : (<>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div className="m3a-fcol" style={{ flex: "1 1 100px" }}><label htmlFor="bd-d" className="m3a-lbl">Day</label>
            <select id="bd-d" aria-label="Birthday day" className="m3a-field" value={bdD} onChange={(e) => setBdD(e.target.value)}>
              <option value="">Not set</option>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
            </select>
          </div>
          <div className="m3a-fcol" style={{ flex: "2 1 160px" }}><label htmlFor="bd-m" className="m3a-lbl">Month</label>
            <select id="bd-m" aria-label="Birthday month" className="m3a-field" value={bdM} onChange={(e) => setBdM(e.target.value)}>
              <option value="">Not set</option>
              {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
            </select>
          </div>
        </div>
        {bdBad && <p role="alert" className="m3a-alert">{MONTHS[Number(bdM) - 1]} doesn&apos;t have {bdD} days.</p>}
        {bdHalf && bdChanged && <p role="alert" className="m3a-alert">Pick both a day and a month, or clear both.</p>}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="m3-btn m3-btn-filled" disabled={!bdChanged || bdBad || bdHalf || setPerson.isPending}
            onClick={() => {
              const birthday = bdD ? `${bdM.padStart(2, "0")}-${bdD.padStart(2, "0")}` : null;
              act({ email: person.email, birthday }, birthday ? "Birthday saved" : "Birthday removed");
            }}>Save birthday</button>
          {(bdD || bdM) && <button type="button" className="m3-btn m3-btn-text" onClick={() => { setBdD(""); setBdM(""); }}>Clear</button>}
        </div>
        </>)}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}><span id="bd-s" style={{ flex: 1 }}>Show on their birthday in the Feed</span><Switch labelledBy="bd-s" on={!person.hideBirthday} disabled={setPerson.isPending} onToggle={() => act({ email: person.email, hideBirthday: !person.hideBirthday }, person.hideBirthday ? "Birthday will show" : "Birthday hidden")} /></div>
      </section>

      </div>

      {fix && <FixDay person={person} days={days} start={fix} onClose={() => setFix(null)} />}
    </section>
  );
}

function FixDay({ person, days, start, onClose }: { person: PersonRow; days: PersonMonth["days"]; start: { date: string; where: "in" | "remote" | "out" | ""; inTime?: string; outTime?: string }; onClose: () => void }) {
  const today = todayIST();
  const [date, setDate] = useState(start.date || lastWeekday(today));
  const [where, setWhere] = useState(start.where);
  const [inTime, setInTime] = useState(start.inTime ?? "");
  const [outTime, setOutTime] = useState(start.outTime ?? "");
  const fixDay = useFixDay();
  const snack = useSnack();
  const validIso = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const target = useAdminPerson(validIso ? person.email : null, validIso ? date.slice(0, 7) : today.slice(0, 7));
  const activeDays = target.data?.days ?? days;
  const known = activeDays.find((d) => d.date === date);
  const kind = known ? kindOf(known, today) : null;
  const offReason = validIso ? (known?.holiday ?? (known?.closedReason ? `Office closed: ${known.closedReason}` : nonWorkingReason(date))) : null;
  const working = validIso && (known ? known.working : isWorkingDay(date));
  const waitingMonth = validIso && date <= today && working && !known && target.isPending;
  const timeBad = !!inTime && !!outTime && outTime < inTime;
  const bad = !date ? "" : date > today ? "You can't mark a future day." : !working ? `${offReason ?? "Not a working day"}.` : target.isError && !known ? target.error.message : kind === "closed" ? "The office was closed that day." : kind === "leave" ? "That day is leave from Zoho People. It can only change there." : timeBad ? "Check-out can't be before check-in." : "";
  const timeChanged = !!inTime || !!outTime;
  const cant = !validIso || !!bad || waitingMonth || (target.isError && !known) || !where || (kind === where && !timeChanged) || fixDay.isPending;
  const label = where === "in" ? "In office" : where === "remote" ? "Remote" : "Not in office";
  const save = () => fixDay.mutate(
    {
      email: person.email,
      date,
      mode: where === "in" ? "office" : where === "remote" ? "remote" : "none",
      ...(where !== "out" && inTime ? { checkInTime: inTime } : {}),
      ...(where !== "out" && outTime ? { checkOutTime: outTime } : {}),
    },
    { onSuccess: () => { snack(`${dayLabel(date)} changed to ${label}`); onClose(); }, onError: (e) => snack(e.message) },
  );
  return (
    <Sheet open onClose={onClose} label="Fix a day">
      <h2 className="m3-title" style={{ fontSize: 22, lineHeight: "28px" }}>Fix a day</h2>
      <span className="m3-small" style={{ marginTop: -8 }}>{person.name}</span>
      <div className="m3a-fcol"><label htmlFor="fx-d" className="m3a-lbl">Date</label><input id="fx-d" type="date" className="m3a-field" max={today || yesterday(today)} value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <span id="fx-q" className="m3a-lbl">Where were they?</span>
      <div role="radiogroup" aria-labelledby="fx-q" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" role="radio" className="m3a-radio" aria-checked={where === "in"} onClick={() => setWhere("in")}>In office</button>
        <button type="button" role="radio" className="m3a-radio" aria-checked={where === "remote"} onClick={() => setWhere("remote")}>Remote</button>
        <button type="button" role="radio" className="m3a-radio" aria-checked={where === "out"} onClick={() => setWhere("out")}>Not in office</button>
      </div>
      {where !== "out" && (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div className="m3a-fcol" style={{ flex: "1 1 130px" }}><label htmlFor="fx-in" className="m3a-lbl">Check-in (optional IST)</label><input id="fx-in" type="time" className="m3a-field" value={inTime} onChange={(e) => setInTime(e.target.value)} /></div>
          <div className="m3a-fcol" style={{ flex: "1 1 130px" }}><label htmlFor="fx-out" className="m3a-lbl">Check-out (optional IST)</label><input id="fx-out" type="time" className="m3a-field" value={outTime} onChange={(e) => setOutTime(e.target.value)} /></div>
        </div>
      )}
      {bad && <p role="alert" className="m3a-alert">{bad}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <button type="button" className="m3-btn m3-btn-text" onClick={onClose}>Cancel</button>
        <button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}
