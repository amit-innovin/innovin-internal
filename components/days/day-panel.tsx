"use client";
import { AskAdmin } from "@/components/home/ask-admin";
import { useEffect, useState } from "react";
import { ArrowUpRight, Building2, House, LoaderCircle, X } from "lucide-react";
import { useCheckIn } from "@/components/home/check-in";
import type { DaysView } from "@/lib/days";
import type { FixReason } from "@/lib/queries";
import { useLeaveBalances } from "@/lib/queries";
import { isMissing, type Day } from "./calendar";
import { fullDay, shortDay } from "./format";

export const REASONS: [FixReason, string][] = [["forgot", "Forgot to mark"], ["wrong-place", "Marked the wrong place"], ["phone-off", "Phone was off"], ["location", "Location didn't work"], ["other", "Other"]];
const reasonLabel = (r: string) => REASONS.find(([k]) => k === r)?.[1] ?? "Other";
const modeWord = (m: string) => (m === "office" ? "Office" : "Remote");
// "21 Nov" from an ISO timestamp, in India time.
const onDay = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export type FixInput = { date: string; to: "office" | "remote"; reason: FixReason };

function Tag({ day, view }: { day: Day; view: DaysView }) {
  let text = "", tone = "neutral";
  if (day.mode) { text = (day.mode === "office" ? "Office day" : "Remote") + (day.source === "admin" ? " · fixed by admin" : ""); tone = day.mode; }
  else if (isMissing(view, day)) { text = "Not marked"; tone = "missing"; }
  else if (day.date === view.today && !day.leave && !day.closed) { text = "Today · not marked yet"; tone = "office"; }
  else if (day.leave) { text = day.leave === "approved" ? "Leave" : "Leave · pending"; tone = "leave"; }
  else if (day.closed) text = "Office closed";
  else if (day.off) text = day.off;
  return text ? <span className="dy-tag" data-tone={tone}>{text}</span> : null;
}

// One day, in a sheet on phones and docked beside the calendar on desktop (boards DaysPhone /
// DaysDesktop): how a past day counted and Request a fix, marking today, or a leave or closed day.
export function DayPanel({ view, day, fixing, setFixing, onFix, onWithdraw, onClose, docked }: {
  view: DaysView; day: Day; fixing: boolean; setFixing: (on: boolean) => void;
  onFix: (v: FixInput) => void; onWithdraw: (id: string) => void; onClose: () => void; docked: boolean;
}) {
  const zohoUrl = useLeaveBalances().data?.applyUrl ?? "https://people.zoho.com/";
  const checkIn = useCheckIn();
  const isToday = day.date === view.today;
  const missing = isMissing(view, day);
  const past = day.date < view.today;
  const fix = day.fix;
  const pending = fix?.status === "pending";
  // A declined ask stays visible, with the admin's note, until a newer one replaces it.
  const declined = fix?.status === "declined";
  const askable = past && (!!day.mode || missing);
  const canFix = askable && day.fixable && !pending && !fixing;
  const target = view.summary.target ?? 8;

  const [to, setTo] = useState<"office" | "remote">(day.mode === "office" ? "remote" : "office");
  const [reason, setReason] = useState<FixReason | null>(null);
  useEffect(() => { setTo(day.mode === "office" ? "remote" : "office"); setReason(null); }, [day.date, day.mode]);
  const ready = !!reason && to !== day.mode;
  const send = () => { if (ready && reason) onFix({ date: day.date, to, reason }); };

  return (
    <div className="dy-panel" data-docked={docked || undefined}>
      <div className="dy-panel-head">
        <span className="dy-panel-title"><h3>{fullDay(day.date)}</h3><Tag day={day} view={view} /></span>
        {docked && <button type="button" className="dy-close" aria-label="Close" title="Close (Esc)" onClick={onClose}><X size={18} aria-hidden="true" /></button>}
      </div>

      {day.mode && (
        <>
          <div className="dy-box dy-kv">
            <div><span>Marked as</span><b>{modeWord(day.mode)}</b></div>
            <hr />
            <div><span>Recorded by</span><b>{day.source === "admin" ? "Fixed by admin" : "You"}</b></div>
          </div>
          <div className="dy-box dy-why">
            <b data-tone={day.mode === "office" ? "good" : "info"} aria-hidden="true">{day.mode === "office" ? "✓" : "i"}</b>
            <span>
              {day.source === "admin"
                ? `Fixed by an admin${day.fixedAt ? ` on ${onDay(day.fixedAt)}` : ""}. ${day.mode === "office" ? `Office days count toward your ${target}.` : "Remote days don’t count toward office days."}`
                : day.mode === "office" ? `Marked in the office. Office days count toward your ${target}.` : "Marked as remote. Remote days don’t count toward office days."}
            </span>
          </div>
        </>
      )}
      {missing && <div className="dy-box">Nothing was marked this day, so it doesn&apos;t count. If you were working, ask for a fix.</div>}

      {pending && fix && (
        <div className="dy-pending" role="status">
          <span><b>Fix requested</b> · change to {modeWord(fix.to)} ({reasonLabel(fix.reason)}). An admin will approve or decline it.</span>
          <button type="button" className="m3-btn" disabled={fix.id === "local"} onClick={() => onWithdraw(fix.id)}>Withdraw</button>
        </div>
      )}
      {declined && fix && !fixing && (
        <div className="dy-declined" role="status">
          <b>Fix declined</b> · you asked for {modeWord(fix.to)} on {onDay(fix.at)}.
          {fix.note && <span className="dy-note">“{fix.note}”</span>}
        </div>
      )}
      {canFix && (
        <button type="button" className={`m3-btn ${missing ? "m3-btn-filled" : "m3-btn-tonal"} dy-fix-btn`} onClick={() => setFixing(true)}>{declined ? "Ask again" : "Request a fix"}</button>
      )}
      {askable && !day.fixable && !pending && (
        <div className="dy-box m3-small">This day is too long ago to fix here. Ask an admin to change it.</div>
      )}

      {fixing && askable && day.fixable && (
        <div className="dy-fix" onKeyDown={(e) => { if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); send(); } }}>
          <b>Request a fix</b>
          <span className="dy-lbl" id="dy-should">It should be</span>
          <div className="dy-modes" role="radiogroup" aria-labelledby="dy-should">
            {(["office", "remote"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={to === m} disabled={day.mode === m} onClick={() => setTo(m)}>{m === "office" ? "In the office" : "Remote"}</button>
            ))}
          </div>
          <span className="dy-lbl" id="dy-why">Why</span>
          <div className="dy-reasons" role="radiogroup" aria-labelledby="dy-why">
            {REASONS.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={reason === k} onClick={() => setReason(k)}>{label}</button>)}
          </div>
          <div className="dy-fix-actions">
            <span className="m3-small dy-wide-only"><kbd>Enter</kbd> sends · <kbd>Esc</kbd> cancels</span>
            <button type="button" className="m3-btn m3-btn-text" onClick={() => setFixing(false)}>Cancel</button>
            <button type="button" className="m3-btn m3-btn-filled" disabled={!ready} onClick={send}>Send to admin</button>
          </div>
        </div>
      )}

      {isToday && !day.mode && !day.leave && !day.closed && day.working && (
        <>
          <b className="dy-sub">Mark attendance</b>
          {checkIn.step === "checking" ? (
            <div role="status" className="dy-box dy-checking"><LoaderCircle size={20} className="m3-spin" aria-hidden="true" />Checking your office location…</div>
          ) : checkIn.problem && (
            <div role="alert" className="dy-box dy-problem"><b>{checkIn.problem.title}</b><span>{checkIn.problem.body}</span>{checkIn.problem.canAsk && !pending && <AskAdmin className="m3-btn m3-btn-outlined dy-start" />}</div>
          )}
          {checkIn.step !== "closed" && (
            <>
              <button type="button" className="dy-opt" disabled={checkIn.busy} onClick={() => void checkIn.checkIn()}><span data-tone="office"><Building2 size={20} aria-hidden="true" /></span><b>In the office</b></button>
              {checkIn.canRemote && <button type="button" className="dy-opt" disabled={checkIn.busy} onClick={checkIn.checkInRemote}><span data-tone="remote"><House size={20} aria-hidden="true" /></span><b>Working remotely</b></button>}
            </>
          )}
        </>
      )}

      {!day.mode && day.leave && (
        <>
          <div className="dy-box">{day.leave === "approved" ? "Approved in Zoho People. Leave days don’t count against your office days." : "Waiting for your approver in Zoho People."}</div>
          <a href={zohoUrl} target="_blank" rel="noopener noreferrer" className="m3-btn m3-btn-tonal dy-start">Open in Zoho People<ArrowUpRight size={16} aria-hidden="true" /></a>
        </>
      )}
      {!day.mode && !day.leave && day.closed && <div className="dy-box">The office is closed{day.closed ? ` for ${day.closed}` : ""}. It isn&apos;t counted as a working day.</div>}
      {!day.mode && !day.leave && !day.closed && !day.working && <div className="dy-box">{day.off ?? "Not a working day"}. It isn&apos;t counted.</div>}
      {!past && !isToday && day.working && !day.leave && !day.closed && <div className="dy-box">{day.planned ? `Planned for ${shortDay(day.date)}.` : "Not planned."} Tap the date on the calendar to change it.</div>}
    </div>
  );
}
