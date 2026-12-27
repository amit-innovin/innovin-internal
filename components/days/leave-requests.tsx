"use client";
import { ArrowUpRight } from "lucide-react";
import { StatusChip, type ChipTone } from "@/components/m3";
import { useLeaveBalances, useMyLeaveRequests, type MyLeaveRequest } from "@/lib/queries";
import { LEAVE_NAMES, type LeaveKey, shortDay } from "./format";

const STATUS: Record<MyLeaveRequest["status"], [string, ChipTone]> = { pending: ["Pending", "warn"], approved: ["Approved", "success"], rejected: ["Rejected", "neutral"], cancelled: ["Cancelled", "neutral"] };
const name = (r: MyLeaveRequest) => `${LEAVE_NAMES[r.leaveType as LeaveKey] ?? "Other"} leave`;
const span = (from: string, to: string) => (from === to ? shortDay(from) : `${shortDay(from)} – ${shortDay(to)}`);
const when = (r: MyLeaveRequest) => `${span(r.startDate, r.endDate)} · ${r.halfDay ? "Half day" : `${r.days} day${r.days === 1 ? "" : "s"}`}`;

// Leave from this month on (boards DaysPhone / DaysDesktop): this app's requests and Zoho People's,
// with Cancel on your own pending or upcoming ones and the reason when an admin rejected one.
export function LeaveRequests({ today, onCancel }: { today: string; onCancel: (r: MyLeaveRequest, label: string) => void }) {
  const requests = useMyLeaveRequests();
  const balances = useLeaveBalances();
  const zoho = balances.data?.zoho;
  const from = `${today.slice(0, 7)}-01`;
  const approved = (zoho?.data?.approved ?? []).filter((r) => r.to >= from);
  const zohoPending = (zoho?.data?.pending ?? []).filter((r) => r.to >= from);
  const rows = (requests.data ?? []).filter((r) => r.type === "leave" && r.endDate >= from && r.status !== "cancelled");
  const stale = zoho?.state === "stale" ? " (last available)" : "";
  const empty = rows.length === 0 && approved.length === 0 && zohoPending.length === 0;
  return (
    <section aria-labelledby="dy-leave" className="td-sec">
      <div className="td-sech"><h2 id="dy-leave">Leave</h2><span className="m3-small">Managed in Zoho People</span></div>
      <div className="m3-card dy-leave">
        {requests.isError ? <p role="alert" className="m3-small">{requests.error.message}</p>
          : empty ? <p className="m3-small">{requests.isPending ? "Loading…" : "No leave this month or after."}</p>
          : (
            <ul>
              {rows.map((r) => {
                const [label, tone] = STATUS[r.status];
                const canCancel = r.status === "pending" || (r.status === "approved" && r.startDate > today);
                return (
                  <li key={r.id}>
                    <span className="dy-leave-main">
                      <b>{name(r)}</b>
                      <span className="m3-small">{when(r)}</span>
                      {r.status === "rejected" && r.decisionNote && <span className="m3-small dy-note">“{r.decisionNote}”</span>}
                    </span>
                    <StatusChip tone={tone}>{label}</StatusChip>
                    {canCancel && <button type="button" className="m3-btn m3-btn-outlined dy-small-btn" aria-label={`Cancel ${name(r)}, ${when(r)}`} onClick={() => onCancel(r, span(r.startDate, r.endDate))}>Cancel</button>}
                  </li>
                );
              })}
              {zohoPending.map((r) => (
                <li key={`zp-${r.id}`}>
                  <span className="dy-leave-main"><b>{r.type}</b><span className="m3-small">{span(r.from, r.to)} · Zoho People{stale}</span></span>
                  <StatusChip tone="warn">Pending</StatusChip>
                </li>
              ))}
              {approved.map((r) => (
                <li key={`za-${r.id}`}>
                  <span className="dy-leave-main"><b>{r.type}</b><span className="m3-small">{span(r.from, r.to)} · Zoho People{stale}</span></span>
                  <StatusChip tone="success">Approved</StatusChip>
                </li>
              ))}
            </ul>
          )}
        <a href={balances.data?.applyUrl ?? "https://people.zoho.com/"} target="_blank" rel="noopener noreferrer" className="m3-btn m3-btn-tonal dy-start">Apply for leave in Zoho People<ArrowUpRight size={16} aria-hidden="true" /></a>
      </div>
    </section>
  );
}
