"use client";
// One employee in Admin › People (board: AdminPeople, the right-hand panel; full screen below 1120px).
// Live status, pending fix requests, the month calendar with an inline Fix a day (and Zoho People's
// word for the day), the attendance log, leave balances with the Zoho snapshot and leave decisions,
// joining date, usual office days, steps, access switches and birthday. Edits save as you go.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/m3";
import { showUndoToast } from "@/components/m3/undo-toast";
import {
  birthdayInput, dayKind, lastWorkday, modeWord, offsetInput, snapStep, waitingDays, zohoDiffers, zohoMode, zohoWord, MONTH_NAMES, type DayKind,
} from "@/lib/admin-people";
import { nonWorkingReason } from "@/lib/leave";
import { useAdminPerson, useSetLeaveBalance, useSetPerson, type PersonMonth, type PersonRow } from "@/lib/queries";
import { DayFixer, FixRequestBox, SavedNote, useSaved } from "./day-fixer";
import { useLeaveDecision, usePersonDayFix, usePersonFixDecision, type Mode } from "./people-writes";
import { Switch, dayLabel, hhmmIST, timeAMPM, todayIST, useMe } from "./ui";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LEAVE_NAMES: Record<string, string> = { cl: "Casual", sl: "Sick", el: "Earned", fl: "Flexible" };
const SNAP_KEYS = ["cl", "sl", "el", "fl"] as const;
type SnapKey = (typeof SNAP_KEYS)[number];
const first = (name: string) => name.split(" ")[0];
const dayShort = (iso: string) => `${Number(iso.slice(8))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${iso.slice(0, 4)}`;
const range = (a: string, b: string) => (a === b ? dayLabel(a) : `${dayLabel(a)} – ${dayLabel(b)}`);
type Day = PersonMonth["days"][number];

// Why the office is shut that day (null on a working day).
const closedOf = (d: Day) => (d.working ? null : d.closedReason ? `Office closed: ${d.closedReason}` : d.holiday ?? nonWorkingReason(d.date) ?? "Not a working day");

export type PanelNav = { pos: number; total: number; prev: (() => void) | null; next: (() => void) | null };

export function PersonPanel({ person, month, onClose, fixDate, onFixDate, nav }: {
  person: PersonRow; month: string; onClose: () => void; fixDate: string | null; onFixDate: (d: string | null) => void; nav: PanelNav;
}) {
  const detail = useAdminPerson(person.email, month);
  const setPerson = useSetPerson();
  const setLeaveBal = useSetLeaveBalance();
  const fixDay = usePersonDayFix(person.email, month);
  const decideFix = usePersonFixDecision(person.email, month);
  const personKey = ["admin", "person", person.email, month];
  const decideLeave = useLeaveDecision<PersonMonth>(personKey, (d, v) => d && {
    ...d, leave: { ...d.leave, appRequests: d.leave.appRequests.map((r) => (r.id === v.id ? { ...r, status: v.status, decisionNote: v.note ?? r.decisionNote } : r)) },
  });
  const [saved, track] = useSaved();
  const me = useMe().toLowerCase();
  const today = todayIST();
  const isSelf = person.email === me;
  const fn = first(person.name);
  const data = detail.data;
  const days = data?.days ?? [];
  const emp = data?.employee;
  const leave = data?.leave;
  const steps = data?.steps;
  const monthName = MONTH_NAMES[Number(month.slice(5)) - 1];
  const zohoMeta = [data?.zohoProfile?.employeeCode, data?.zohoProfile?.designation, data?.zohoProfile?.department].filter(Boolean).join(" · ");
  const zohoByDate = new Map((data?.zohoAttendance ?? []).map((z) => [z.date, zohoWord(z.status, z.checkIn)]));

  // Switches and fields change here at once; the server catches up (and a failure puts them back).
  const [prof, setProf] = useState({ exempt: person.exempt, admin: person.role === "admin", left: person.left, hideBirthday: person.hideBirthday });
  const [joinedOn, setJoinedOn] = useState(person.joinedOn ?? "");
  const [officeDays, setOfficeDays] = useState<number[]>(person.officeDays ?? []);
  const [offset, setOffset] = useState(String(person.stepsOffset ?? 0));
  const [bdD, setBdD] = useState(person.birthday ? String(Number(person.birthday.slice(3))) : "");
  const [bdM, setBdM] = useState(person.birthday ? String(Number(person.birthday.slice(0, 2))) : "");
  const [confirmLeft, setConfirmLeft] = useState(false);
  const [snapOpen, setSnapOpen] = useState(false);
  const [snap, setSnap] = useState<Partial<Record<SnapKey, number>> | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejNote, setRejNote] = useState("");
  // Autosaves wait a moment for typing to settle; closing the panel or moving on (j / k) sends any
  // still waiting at once, so nothing typed is lost.
  const timers = useRef<Record<string, { t: ReturnType<typeof setTimeout>; run: () => void }>>({});
  useEffect(() => { const pending = timers.current; return () => { for (const k in pending) { clearTimeout(pending[k].t); pending[k].run(); } }; }, []);
  // The joining date can come from Zoho People (personMonth syncs it); show it once it arrives.
  const syncedJoin = useRef(false);
  useEffect(() => { if (!syncedJoin.current && emp) { syncedJoin.current = true; if (emp.joinedOn && !person.joinedOn) setJoinedOn(emp.joinedOn); } }, [emp, person.joinedOn]);

  const save = (input: Omit<Parameters<typeof setPerson.mutateAsync>[0], "email">) =>
    setPerson.mutateAsync({ email: person.email, ...input }).then(() => true, (e: Error) => { toast.error(e.message); return false; });
  const later = (key: string, run: () => void, ms = 600) => {
    clearTimeout(timers.current[key]?.t);
    timers.current[key] = { run, t: setTimeout(() => { delete timers.current[key]; run(); }, ms) };
  };

  type Flag = "exempt" | "admin" | "left" | "hideBirthday";
  const API: Record<Flag, (on: boolean) => Omit<Parameters<typeof setPerson.mutateAsync>[0], "email">> = {
    exempt: (on) => ({ officeExempt: on }), admin: (on) => ({ role: on ? "admin" : "member" }), left: (on) => ({ left: on }), hideBirthday: (on) => ({ hideBirthday: on }),
  };
  const flip = async (flag: Flag, on: boolean, text: string, undo: boolean) => {
    setProf((p) => ({ ...p, [flag]: on }));
    if (!(await save(API[flag](on)))) { setProf((p) => ({ ...p, [flag]: !on })); return; }
    if (!undo) { toast(text); return; }
    showUndoToast({ text, onUndo: async () => { setProf((p) => ({ ...p, [flag]: !on })); if (!(await save(API[flag](!on)))) setProf((p) => ({ ...p, [flag]: on })); } });
  };

  // ---- calendar + inline fixer ----
  const cells = days.map((d) => {
    const closed = closedOf(d);
    const kind = dayKind({ closed, future: d.date > today }, d.mode ?? undefined);
    const word = zohoByDate.get(d.date) ?? null;
    const differs = kind !== "closed" && kind !== "future" && zohoDiffers(word, d.mode);
    return { d, closed, kind, word, differs, ask: data?.fixes.find((f) => f.date === d.date) ?? null };
  });
  const lead = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const open = fixDate ? cells.find((c) => c.d.date === fixDate) : undefined;
  const editable = cells.filter((c) => c.kind !== "future");
  const openAt = open ? editable.findIndex((c) => c.d.date === open.d.date) : -1;
  const setDay = (c: (typeof cells)[number], mode: Mode, text?: string) => {
    const prevMode: Mode = c.kind === "office" || c.kind === "remote" ? c.kind : "none";
    const prevTime = c.d.checkInAt ? hhmmIST(c.d.checkInAt) : undefined;
    void track("fx", () => fixDay({
      email: person.email, date: c.d.date, mode, checkInTime: prevMode !== "none" ? prevTime : undefined, prev: { mode: prevMode, checkInTime: prevTime },
      text: text ?? `${dayLabel(c.d.date)} → ${modeWord(mode === "none" ? null : mode)} for ${fn}`,
    }));
  };
  const approveFix = (f: PersonMonth["fixes"][number]) => decideFix({ id: f.id, email: person.email, date: f.date, action: "approve", to: f.to, text: `Approving ${fn}’s fix for ${dayLabel(f.date)}…` });
  const declineFix = (f: PersonMonth["fixes"][number], note: string) => decideFix({ id: f.id, email: person.email, date: f.date, action: "decline", to: f.to, note, text: "Declining with your note…" });
  const kindAt = (date: string): DayKind => cells.find((c) => c.d.date === date)?.kind ?? "none";
  const current = (k: DayKind) => (k === "office" || k === "remote" || k === "leave" ? k : "none");

  // ---- log ----
  const approved = new Set(data?.approvedFixes ?? []);
  const log = [...days].filter((d) => (d.mode === "office" || d.mode === "remote") && d.date <= today).reverse();
  const zList = cells.filter((c) => c.word && c.d.date <= today).reverse().sort((a, b) => Number(b.differs) - Number(a.differs));
  const zDiffer = zList.filter((c) => c.differs).length;

  // ---- leave snapshot ----
  const snapNow: Partial<Record<SnapKey, number>> = snap ?? (leave?.snapshotAvailable as Partial<Record<SnapKey, number>> | undefined) ?? {};
  const stepSnap = (k: SnapKey, dir: 1 | -1) => {
    const base = snapNow[k] ?? leave?.ledger.find((l) => l.type === k)?.remaining ?? 0;
    const next = { ...snapNow, [k]: snapStep(base, dir) };
    setSnap(next);
    later("snap", () => void track("snap", () => setLeaveBal.mutateAsync({ email: person.email, available: next, reconciledRequestIds: leave?.reconciledRequestIds ?? [] }).then(() => true, (e: Error) => { toast.error(e.message); return false; })));
  };

  // ---- profile ----
  const offN = offsetInput(offset);
  const bd = birthdayInput(bdD, bdM);
  const setBirthday = (d: string, m: string) => {
    setBdD(d); setBdM(m);
    const r = birthdayInput(d, m);
    if (r.ok) later("bd", () => void track("bd", () => save({ birthday: r.value })));
  };
  const zohoBirthday = data?.zohoProfile?.birthday ?? null;
  const usual = prof.exempt ? "Fully remote" : officeDays.length ? `Usually ${[...officeDays].sort((a, b) => a - b).map((i) => WEEKDAYS[i]).join(", ")}` : "Usual days not set";
  const live = person.today === "office" ? "Office today · marked" : person.today === "remote" ? "Remote today" : person.today === "leave" ? `On leave · ${(person.leaveType ?? "Leave").toUpperCase()}` : "Not marked today";
  const tags = [
    prof.admin && { l: "Admin", bg: "#CAE6FF", fg: "#001E30" }, prof.left && { l: "Left", bg: "#FFDAD6", fg: "#410002" }, prof.exempt && { l: "Exempt", bg: "#EBEEF4", fg: "#41474D" },
  ].filter(Boolean) as { l: string; bg: string; fg: string }[];
  const history = leave ? [
    ...leave.appRequests.filter((r) => r.type === "leave").slice(0, 6).map((r) => ({ kind: "app" as const, r })),
    ...(leave.zohoPending ?? []).slice(0, 5).map((z) => ({ kind: "zp" as const, z })),
    ...leave.zohoApproved.slice(0, 5).map((z) => ({ kind: "za" as const, z })),
  ] : [];

  return (
    <section aria-labelledby="ap-p-h" className="m3a-panel ap-panel">
      <div className="ap-p-nav">
        <button type="button" className="ap-btn ap-btn-sm" data-tone="soft" disabled={!nav.prev} onClick={() => nav.prev?.()} aria-label="Previous person"><span className="ap-kbd">k</span> ‹</button>
        <button type="button" className="ap-btn ap-btn-sm" data-tone="soft" disabled={!nav.next} onClick={() => nav.next?.()} aria-label="Next person">› <span className="ap-kbd">j</span></button>
        <span className="ap-xs" style={{ flex: 1, fontVariantNumeric: "tabular-nums" }}>{nav.pos > 0 ? `${nav.pos} of ${nav.total}` : ""}</span>
        <button type="button" className="ap-x ap-x-lg" onClick={onClose} aria-label={`Close ${person.name}`}>×</button>
      </div>
      <div className="m3a-panel-body ap-p-body">
        {/* header */}
        <div className="ap-p-head">
          <Avatar name={person.name} pic={person.pic} size={48} />
          <div className="ap-p-id">
            <span className="ap-p-name"><h2 id="ap-p-h">{person.name}</h2>{tags.map((t) => <span key={t.l} className="ap-tag" style={{ background: t.bg, color: t.fg }}>{t.l}</span>)}</span>
            <span className="ap-xs" style={{ overflowWrap: "anywhere" }}>{person.email}</span>
            {zohoMeta && <span className="ap-xs">{zohoMeta}</span>}
            <span className="ap-xs">{usual} · {joinedOn ? `Joined ${dayShort(joinedOn)}` : "Joining date not set"}</span>
          </div>
        </div>

        {/* live banner */}
        <div className="ap-live" data-today={person.today ?? "none"}>
          <span className="ap-live-line"><i aria-hidden="true" />{live}</span>
          {data && (
            <span className="ap-live-tags">
              <span className="ap-tag ap-tag-out" style={{ color: "#006493" }}>{data.summary.office}{data.summary.target !== null && !prof.exempt ? `/${data.summary.target}` : ""} office days</span>
              <span className="ap-tag ap-tag-out" style={{ color: "#0C1D29" }}>{data.summary.remote} remote</span>
              <span className="ap-tag ap-tag-out" style={{ color: "#65587B" }}>{data.summary.leave} leave</span>
            </span>
          )}
        </div>

        {/* pending fix requests */}
        {(data?.fixes ?? []).map((f) => (
          <FixRequestBox key={f.id} card first={fn} current={current(kindAt(f.date))} ask={f} wait={waitingDays(f.createdAt, Date.now()).text}
            head={<span className="ap-ask-line"><b>Fix requested · {dayLabel(f.date)}</b><br />{modeWord(f.from)} → {modeWord(f.to)}</span>}
            onApprove={() => approveFix(f)} onDecline={(note) => declineFix(f, note)} />
        ))}

        {/* calendar */}
        <section aria-labelledby="ap-cal-h" className="ap-cal-sec">
          <div className="ap-row-between"><h3 id="ap-cal-h">{monthName} attendance</h3>
            <button type="button" className="ap-btn ap-btn-sm" data-tone="outline" onClick={() => onFixDate(lastWorkday(cells.map((c) => ({ date: c.d.date, closed: c.closed })), month < today.slice(0, 7) ? "9999-12-31" : today) ?? editable[editable.length - 1]?.d.date ?? null)}>Fix a day</button>
          </div>
          <div className="ap-cal" aria-hidden="true">{WEEKDAYS.map((w, i) => <span key={w} className="ap-xs" style={{ fontWeight: i < 5 ? 700 : 400 }}>{w}</span>)}</div>
          <div className="ap-cal">
            {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
            {cells.map((c) => {
              const n = Number(c.d.date.slice(8));
              const planned = c.kind === "future" && c.d.planned;
              const word = c.kind === "future" ? (planned ? "planned office day" : "nothing marked") : c.kind === "closed" ? (c.closed ?? "Office closed") : modeWord(c.kind === "none" ? null : c.kind);
              const tip = `${dayLabel(c.d.date)}: ${word}${c.ask ? " · fix requested" : ""}${c.differs ? " · Zoho differs" : ""}${c.d.checkInAt && (c.kind === "office" || c.kind === "remote") ? ` · ${timeAMPM(c.d.checkInAt)}` : ""}`;
              const attrs = { "data-k": c.kind, "data-planned": planned || undefined, "data-open": fixDate === c.d.date || undefined, "data-ask": !!c.ask || undefined, "data-today": c.d.date === today || undefined, title: tip };
              const inner = <>{n}{c.differs && <span className="ap-zdot" aria-hidden="true" />}</>;
              return c.kind === "future"
                ? <span key={c.d.date} className="ap-cday" {...attrs}><span aria-hidden="true">{n}</span><span className="vh">{tip}</span></span>
                : <button key={c.d.date} type="button" className="ap-cday" {...attrs} aria-label={`${tip}. Fix this day`} aria-expanded={fixDate === c.d.date} onClick={() => onFixDate(fixDate === c.d.date ? null : c.d.date)}>{inner}</button>;
            })}
          </div>
          {detail.isPending ? <span className="ap-xs">Loading the month…</span> : detail.isError && (
            <div role="alert" className="ap-row-between">
              <span className="ap-xs" style={{ color: "#BA1A1A" }}>{detail.error.message}</span>
              <button type="button" className="ap-btn ap-btn-sm" data-tone="ghost" onClick={() => detail.refetch()}>Try again</button>
            </div>
          )}
          <div className="ap-legend ap-legend-cal">
            {[["Office", "#006493", "0", "none"], ["Remote", "#D3E5F5", "1px solid #6BA2C8", "none"], ["Leave", "#EBDCFF", "1px solid #7D5BA6", "none"], ["Closed", "#E5E8EE", "1px dashed #71787E", "none"], ["Not marked", "#FFFFFF", "1px solid #C1C7CE", "none"], ["Fix requested", "#FFFFFF", "1px solid #C1C7CE", "0 0 0 2px #E7A33E"], ...(zohoByDate.size ? [["Zoho differs", "#BA1A1A", "0", "none"]] : [])]
              .map(([l, fill, border, ring]) => <span key={l}><i style={{ background: fill, border, boxShadow: ring, borderRadius: 4 }} />{l}</span>)}
          </div>
          {open && (
            <div className="ap-fx-inline" role="group" aria-label="Fix a day">
              <DayFixer title={dayLabel(open.d.date)} kind={open.kind} closed={open.closed} saved={saved.fx ?? ""} first={fn} ask={open.ask}
                onClose={() => onFixDate(null)}
                step={{ prev: openAt > 0 ? () => onFixDate(editable[openAt - 1].d.date) : null, next: openAt >= 0 && openAt < editable.length - 1 ? () => onFixDate(editable[openAt + 1].d.date) : null }}
                zoho={open.word ? { word: open.word, differs: open.differs, onUse: zohoMode(open.word) ? () => setDay(open, zohoMode(open.word!)!, `${dayLabel(open.d.date)} set to match Zoho People`) : null } : null}
                onSet={(mode) => setDay(open, mode)}
                onApprove={() => open.ask && approveFix(open.ask)} onDecline={(note) => open.ask && declineFix(open.ask, note)} />
            </div>
          )}
        </section>

        {/* attendance log */}
        <section aria-label="Attendance log" className="ap-sub">
          <div className="ap-row-between"><span className="ap-lbl">Attendance log ({monthName})</span><span className="ap-xs">{log.length} {log.length === 1 ? "day" : "days"}</span></div>
          {log.length ? log.slice(0, 8).map((d) => {
            const src = approved.has(d.date) ? ["Fix request · approved", "#FFDDB0", "#4A2800"] : d.source === "admin" ? ["Admin fix", "#FFDDB0", "#4A2800"] : ["Self", "#EBEEF4", "#41474D"];
            return (
              <div key={d.date} className="ap-log-row">
                <b>{dayLabel(d.date)} · {modeWord(d.mode)}</b>
                {d.checkInAt && <span className="ap-xs ap-log-time">{timeAMPM(d.checkInAt)}{d.checkedOut ? " · Checked out" : ""}</span>}
                <span className="ap-tag" style={{ background: src[1], color: src[2] }}>{src[0]}</span>
              </div>
            );
          }) : <span className="ap-xs">No days marked in {monthName}.</span>}
          {!!data?.changes.length && (
            <div className="ap-sub-part">
              <span className="ap-lbl">Admin edits</span>
              {data.changes.slice(0, 5).map((c) => <span key={c.id} className="ap-xs">• {dayLabel(c.date)} → {modeWord(c.to)} · {c.by.split("@")[0]}</span>)}
            </div>
          )}
          {data && (zList.length ? (
            <div className="ap-sub-part">
              <span className="ap-lbl">Zoho People attendance ({zList.length}){zDiffer ? ` · ${zDiffer} differ` : ""}</span>
              {zList.slice(0, 6).map((c) => (
                <span key={c.d.date} className="ap-xs ap-zrow">• {dayLabel(c.d.date)} · {c.word}{c.differs && <span className="ap-tag" style={{ background: "#FFDAD6", color: "#410002" }}>≠ app: {modeWord(c.d.mode)}</span>}</span>
              ))}
            </div>
          ) : <span className="ap-xs ap-sub-part">No Zoho People attendance for {monthName}, so nothing to compare.</span>)}
        </section>

        {/* leaves */}
        {leave && (
          <section aria-label="Leaves and balances" className="ap-sub" style={{ gap: 10 }}>
            <div className="ap-row-between"><b style={{ fontSize: 14, color: "#65587B" }}>🌴 Leaves ({leave.year})</b>
              <button type="button" className="ap-btn ap-btn-sm" aria-expanded={snapOpen} onClick={() => setSnapOpen((o) => !o)}>{snapOpen ? "Done" : "Update snapshot"}</button>
            </div>
            <div className="ap-tiles">
              {leave.ledger.map((l) => {
                const z = leave.zoho?.data?.balances.find((b) => b.type === l.type);
                return (
                  <div key={l.type} className="ap-tile">
                    <span className="ap-xs">{LEAVE_NAMES[l.type] ?? l.type.toUpperCase()} leave</span>
                    <span><b>{z?.remaining ?? l.remaining ?? "—"}</b> <span className="ap-xs">{z ? "left" : `/ ${l.entitled} left`}</span></span>
                    <span className="ap-xs" style={{ fontSize: 11 }}>{z ? `${z.booked ?? 0} booked in Zoho` : `${l.used} used · ${l.pending} pending`}</span>
                  </div>
                );
              })}
              {(leave.zoho?.data?.extraBalances ?? []).map((z) => (
                <div key={z.id} className="ap-tile">
                  <span className="ap-xs">{z.name}</span>
                  <span><b>{z.remaining ?? "—"}</b> <span className="ap-xs">{z.unit.toLowerCase()}</span></span>
                  <span className="ap-xs" style={{ fontSize: 11 }}>{z.booked ?? 0} booked in Zoho</span>
                </div>
              ))}
            </div>
            {leave.earned.note && <span className="ap-xs">{leave.earned.note}</span>}
            <span className="ap-xs">Source: {leave.zoho?.data ? "Zoho People live" : leave.source === "zoho-snapshot" ? "Copied Zoho snapshot" : "App requests"}{leave.asOf ? ` · ${dayLabel(leave.asOf.slice(0, 10))}` : ""}</span>
            {snapOpen && (
              <div className="ap-sub-part" style={{ gap: 8 }}>
                <span className="ap-row-between"><span className="ap-lbl">Copy Zoho available balances</span><SavedNote saved={saved.snap ?? ""} /></span>
                <div className="ap-tiles">
                  {SNAP_KEYS.map((k) => (
                    <div key={k} className="ap-snap">
                      <span className="ap-xs" style={{ flex: 1 }}>{LEAVE_NAMES[k]} ({k.toUpperCase()})</span>
                      <button type="button" aria-label={`Less ${LEAVE_NAMES[k]}`} onClick={() => stepSnap(k, -1)}>−</button>
                      <b aria-live="polite">{snapNow[k] ?? "—"}</b>
                      <button type="button" aria-label={`More ${LEAVE_NAMES[k]}`} onClick={() => stepSnap(k, 1)}>+</button>
                    </div>
                  ))}
                </div>
                <span className="ap-xs">Saves as you change it. Only requests after today count on top.</span>
              </div>
            )}
            {history.length > 0 && (
              <div className="ap-sub-part" style={{ gap: 6 }}>
                <span className="ap-lbl">Leave history</span>
                {history.map((h) => {
                  if (h.kind !== "app") {
                    const z = h.z;
                    return (
                      <div key={`${h.kind}-${z.id}`} className="ap-hist">
                        <b>{z.type} · {range(z.from, z.to)} ({z.days}d)</b>
                        <span className="ap-tag" style={h.kind === "zp" ? { background: "#FFDDB0", color: "#4A2800" } : { background: "#EBDCFF", color: "#20142F" }}>{h.kind === "zp" ? "Zoho pending" : "Zoho"}</span>
                      </div>
                    );
                  }
                  const r = h.r;
                  const st = r.status;
                  return (
                    <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div className="ap-hist">
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <b>{(r.leaveType ?? "Leave").toUpperCase()} · {range(r.startDate, r.endDate)} ({r.days}d)</b>
                          {(r.reason || r.decisionNote) && <span className="ap-xs" style={{ display: "block" }}>{r.reason ? `“${r.reason}”` : ""}{r.decisionNote ? `${r.reason ? " · " : ""}Your reason: “${r.decisionNote}”` : ""}</span>}
                        </span>
                        <span className="ap-tag" style={st === "approved" ? { background: "#CDEBD6", color: "#0B3D1F" } : st === "pending" ? { background: "#FFDDB0", color: "#4A2800" } : { background: "#EBEEF4", color: "#41474D" }}>{st}</span>
                        {st === "pending" && (
                          <>
                            <button type="button" className="ap-btn ap-btn-sm" data-tone="tonal" onClick={() => decideLeave({ id: r.id, status: "approved", text: `Approving ${fn}’s leave… they’re told when this closes` })}>Approve</button>
                            <button type="button" className="ap-btn ap-btn-sm" data-tone="decline" onClick={() => { setRejecting(r.id); setRejNote(""); }}>Reject…</button>
                          </>
                        )}
                      </div>
                      {st === "pending" && rejecting === r.id && (
                        <div className="ap-acts">
                          <input className="ap-field" style={{ flex: 1 }} value={rejNote} maxLength={200} autoFocus aria-label="Reason (optional)" placeholder={`Reason ${fn} sees (optional)`} onChange={(e) => setRejNote(e.target.value)} />
                          <button type="button" className="ap-btn ap-btn-sm" data-tone="danger" onClick={() => { const note = rejNote.trim(); setRejecting(null); decideLeave({ id: r.id, status: "rejected", note: note || undefined, text: `Rejecting ${fn}’s leave${note ? " with your reason" : ""}… they’re told when this closes` }); }}>Reject</button>
                          <button type="button" className="ap-btn ap-btn-sm" data-tone="ghost" onClick={() => setRejecting(null)}>Cancel</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* profile */}
        <section aria-label="Profile" className="ap-sub" style={{ gap: 12 }}>
          <div className="ap-col">
            <span className="ap-row-between"><label htmlFor="ap-join" className="ap-lbl">Joining date</label><SavedNote saved={saved.join ?? ""} /></span>
            <input id="ap-join" type="date" className="ap-field" max={today} value={joinedOn} onChange={(e) => {
              const v = e.target.value; setJoinedOn(v);
              if (!v || /^\d{4}-\d{2}-\d{2}$/.test(v)) later("join", () => void track("join", () => save({ joinedOn: v || null })));
            }} />
            {!joinedOn && <span className="ap-xs" style={{ color: "#8A4A00" }}>Joining date missing: Earned leave can’t be worked out without it.</span>}
          </div>
          <div className="ap-col ap-sub-part">
            <span className="ap-row-between"><span id="ap-days-l" className="ap-lbl">Usual office days</span><SavedNote saved={saved.days ?? ""} /></span>
            <div className="ap-wdays" role="group" aria-labelledby="ap-days-l">
              {WEEKDAYS.map((w, i) => {
                const on = officeDays.includes(i);
                return <button key={w} type="button" aria-pressed={on} onClick={() => {
                  const next = on ? officeDays.filter((x) => x !== i) : [...officeDays, i].sort((a, b) => a - b);
                  setOfficeDays(next);
                  later("days", () => void track("days", () => save({ officeDays: next })), 300);
                }}>{on ? `✓ ${w}` : w}</button>;
              })}
            </div>
          </div>
          {steps && (
            <div className="ap-col ap-sub-part" style={{ gap: 8 }}>
              <span className="ap-row-between"><b style={{ fontSize: 13, color: "#2E7D4F" }}>👣 10K steps</b><span className="ap-xs" style={{ fontWeight: 600 }}>{steps.totalDays} days · {steps.streak}d streak · Today: {(steps.todaySteps ?? 0).toLocaleString("en-IN")}</span></span>
              <span className="ap-offset">
                <label htmlFor="ap-off" className="ap-xs">Prior days offset</label>
                <input id="ap-off" type="number" min="0" max="10000" className="ap-field" data-bad={offN === null || undefined} aria-invalid={offN === null} value={offset} onChange={(e) => {
                  const v = e.target.value; setOffset(v);
                  const n = offsetInput(v);
                  if (n !== null) later("off", () => void track("off", () => save({ stepsOffset: n })));
                }} />
                {offN === null ? <span className="ap-xs" role="alert" style={{ color: "#BA1A1A", fontWeight: 700 }}>Whole number, 0–10,000</span> : <SavedNote saved={saved.off ?? ""} />}
              </span>
              <span className="ap-xs">Say hi: {emp?.sayHi ?? person.sayHi ? "On" : "Off"} · Steps league: {emp?.stepsLeague ?? person.stepsLeague ? "Joined" : "Off"}</span>
            </div>
          )}
        </section>

        {/* rules & access */}
        <section aria-label="Rules and access" className="ap-sub ap-switches">
          <div className="ap-sw">
            <span className="ap-sw-text"><b id="ap-ex">Exempt from the 8 days</b></span>
            <Switch labelledBy="ap-ex" on={prof.exempt} onToggle={() => void flip("exempt", !prof.exempt, prof.exempt ? "Exemption removed" : "Marked exempt from the 8 days", true)} />
          </div>
          <div className="ap-sw">
            <span className="ap-sw-text"><b id="ap-ad">Admin</b>{isSelf && <span className="ap-xs">You can’t remove yourself. Ask another admin.</span>}</span>
            <Switch labelledBy="ap-ad" on={prof.admin} disabled={isSelf} onToggle={() => void flip("admin", !prof.admin, prof.admin ? "Admin removed" : "Made an admin", true)} />
          </div>
          <div className="ap-sw" style={{ flexWrap: "wrap" }}>
            <span className="ap-sw-text"><b id="ap-lf">Left the company</b>{(prof.left || isSelf) && <span className="ap-xs">{prof.left ? "No calendar invites" : "You can’t mark yourself as left."}</span>}</span>
            <Switch labelledBy="ap-lf" on={prof.left || confirmLeft} disabled={isSelf} onToggle={() => { if (prof.left) void flip("left", false, "Marked as back", true); else setConfirmLeft((v) => !v); }} />
            {confirmLeft && !prof.left && (
              <div role="group" aria-label="Confirm leaving" className="ap-confirm">
                <span style={{ flex: 1, fontSize: 13 }}>Remove {person.name}’s access and stop calendar invites?</span>
                <button type="button" className="ap-btn ap-btn-sm" data-tone="ghost" style={{ color: "#410002" }} onClick={() => setConfirmLeft(false)}>Cancel</button>
                <button type="button" className="ap-btn ap-btn-sm" data-tone="danger" onClick={() => { setConfirmLeft(false); void flip("left", true, "Marked as left", false); }}>Mark as left</button>
              </div>
            )}
          </div>
        </section>

        {/* birthday */}
        <section aria-labelledby="ap-bd-h" className="ap-bday">
          <span className="ap-row-between"><h3 id="ap-bd-h">Birthday</h3><SavedNote saved={saved.bd ?? ""} /></span>
          {zohoBirthday ? (
            <span className="ap-xs" style={{ fontSize: 13 }}>{Number(zohoBirthday.slice(3))} {MONTH_NAMES[Number(zohoBirthday.slice(0, 2)) - 1]} · from Zoho People</span>
          ) : (
            <>
              <div className="ap-bd-row">
                <span className="ap-col" style={{ flex: 1 }}><label htmlFor="ap-bd-d" className="ap-lbl">Day</label>
                  <select id="ap-bd-d" aria-label="Birthday day" className="ap-field" value={bdD} onChange={(e) => setBirthday(e.target.value, bdM)}>
                    <option value="">Not set</option>
                    {Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
                  </select>
                </span>
                <span className="ap-col" style={{ flex: 2 }}><label htmlFor="ap-bd-m" className="ap-lbl">Month</label>
                  <select id="ap-bd-m" aria-label="Birthday month" className="ap-field" value={bdM} onChange={(e) => setBirthday(bdD, e.target.value)}>
                    <option value="">Not set</option>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
                  </select>
                </span>
                {(bdD || bdM) && <button type="button" className="ap-btn" onClick={() => setBirthday("", "")}>Clear</button>}
              </div>
              {!bd.ok && <span role="alert" className="ap-err">{bd.error}</span>}
            </>
          )}
          <div className="ap-sw" style={{ padding: 0 }}>
            <span id="ap-bd-s" style={{ flex: 1, fontSize: 14 }}>Show on their birthday in the Feed</span>
            <Switch labelledBy="ap-bd-s" on={!prof.hideBirthday} onToggle={() => void flip("hideBirthday", !prof.hideBirthday, prof.hideBirthday ? "Birthday will show" : "Birthday hidden", true)} />
          </div>
        </section>
      </div>
    </section>
  );
}
