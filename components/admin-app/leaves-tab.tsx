"use client";
// Admin › People › Leaves & balances (board: AdminPeople). Pending approvals first, with select and
// Approve all; each decision is held 5 s with Undo (a reject can carry a reason the person sees).
// Then everyone's balances, and recent decisions.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/m3";
import { waitingDays } from "@/lib/admin-people";
import { displayBalances } from "@/lib/leave";
import { useAllAway, useLeaveOverview, type AwayRequest, type PersonRow } from "@/lib/queries";
import { useLeaveDecision } from "./people-writes";
import { Loading, dayLabel, useMe } from "./ui";

const first = (name: string) => name.split(" ")[0];
const range = (a: string, b: string) => (a === b ? dayLabel(a) : `${dayLabel(a)} – ${dayLabel(b)}`);
const joined = (iso: string) => dayLabel(iso, { day: "numeric", month: "short", year: "numeric" });

export function LeavesTab({ people, selected, onPick }: { people: PersonRow[]; selected: string | null; onPick: (email: string) => void }) {
  const overview = useLeaveOverview();
  const away = useAllAway();
  const me = useMe().toLowerCase();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const decide = useLeaveDecision<AwayRequest[]>(["admin", "away"], (d, v) =>
    d?.map((r) => (r.id === v.id ? { ...r, status: v.status, decisionNote: v.note ?? "", decidedBy: me, decidedAt: new Date().toISOString() } : r)));

  const byEmail = useMemo(() => new Map(people.map((p) => [p.email, p])), [people]);
  const nameOf = (email: string) => byEmail.get(email)?.name ?? email.split("@")[0];
  const leaves = (away.data ?? []).filter((a) => a.type === "leave");
  const pending = leaves.filter((a) => a.status === "pending");
  const history = leaves.filter((a) => a.status !== "pending").slice(0, 15);
  const zohoPending = (overview.data?.people ?? []).flatMap((p) => (p.summary.zoho?.data?.pending ?? []).map((row) => ({ email: p.email, name: p.name, ...row })));
  const sel = pending.filter((r) => picked.has(r.id));
  const total = pending.length + zohoPending.length;
  const now = Date.now();

  const approve = (r: AwayRequest) => decide({ id: r.id, status: "approved", text: `Approving ${first(nameOf(r.email))}’s leave… they’re told when this closes` });
  const reject = (r: AwayRequest) => {
    const why = note.trim();
    setRejecting(null); setNote("");
    decide({ id: r.id, status: "rejected", note: why || undefined, text: `Rejecting ${first(nameOf(r.email))}’s leave${why ? " with your reason" : ""}… they’re told when this closes` });
  };
  const approveAll = () => { for (const r of sel) approve(r); setPicked(new Set()); };

  if (!overview.data && !away.data) return <Loading what="leave" error={overview.error ?? away.error} onRetry={() => { overview.refetch(); away.refetch(); }} />;

  const needle = q.trim().toLowerCase();
  const balances = (overview.data?.people ?? []).filter((p) => !byEmail.get(p.email)?.left && (!needle || p.name.toLowerCase().includes(needle) || p.email.includes(needle)));

  return (
    <div className="ap-leaves">
      <section aria-labelledby="ap-pend-h" className="ap-lsec">
        <div className="ap-lsec-head">
          <h2 id="ap-pend-h" style={{ color: total ? "#65587B" : undefined }}>Pending approvals{total ? ` · ${total}` : ""}</h2>
          {pending.length > 0 && (
            <>
              <button type="button" className="ap-link" onClick={() => setPicked(sel.length === pending.length ? new Set() : new Set(pending.map((r) => r.id)))}>{sel.length === pending.length ? "Select none" : "Select all"}</button>
              <Link href="/admin/review?q=leave&from=people" className="ap-btn" data-tone="dark">Review one by one ›</Link>
            </>
          )}
        </div>
        {sel.length > 0 && (
          <div className="ap-bulk" role="group" aria-label="Selected leave requests">
            <b>{sel.length} selected</b>
            <button type="button" className="ap-btn" data-tone="bulk-ghost" onClick={() => setPicked(new Set())}>Clear</button>
            <button type="button" className="ap-btn" data-tone="bulk" onClick={approveAll}>Approve all</button>
          </div>
        )}
        {total > 0 ? (
          <div className="ap-card ap-list">
            {pending.map((r) => {
              const name = nameOf(r.email);
              const on = picked.has(r.id);
              const wait = waitingDays(r.createdAt, now);
              return (
                <div key={r.id} className="ap-lrow-wrap">
                  <div className="ap-lrow">
                    <button type="button" role="checkbox" aria-checked={on} aria-label={`${on ? "Unselect" : "Select"} ${name}`} className="ap-check"
                      onClick={() => setPicked((s) => { const n = new Set(s); if (on) n.delete(r.id); else n.add(r.id); return n; })}>{on ? "✓" : ""}</button>
                    <Avatar name={name} pic={byEmail.get(r.email)?.pic} size={40} />
                    <span className="ap-lrow-text">
                      <b>{name} · {(r.leaveType ?? "Leave").toUpperCase()}</b>
                      <span className="ap-xs">{range(r.startDate, r.endDate)} · {r.halfDay ? "Half day" : `${r.days} day${r.days === 1 ? "" : "s"}`}</span>
                      {r.reason && <span className="ap-xs" style={{ color: "#181C20" }}>“{r.reason}”</span>}
                    </span>
                    <span className="ap-xs ap-wait" data-late={wait.late || undefined}>{wait.text}</span>
                    <span className="ap-acts">
                      <button type="button" className="ap-btn" data-tone="primary" onClick={() => approve(r)}>Approve</button>
                      <button type="button" className="ap-btn" data-tone="decline" onClick={() => { setRejecting(r.id); setNote(""); }}>Reject…</button>
                    </span>
                  </div>
                  {rejecting === r.id && (
                    <div className="ap-acts ap-rej">
                      <input className="ap-field" style={{ flex: 1 }} value={note} maxLength={200} autoFocus aria-label="Reason (optional)" placeholder={`Reason ${first(name)} sees (optional)`}
                        onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") reject(r); }} />
                      <button type="button" className="ap-btn" data-tone="danger" onClick={() => reject(r)}>Reject</button>
                      <button type="button" className="ap-btn" data-tone="ghost" onClick={() => setRejecting(null)}>Cancel</button>
                    </div>
                  )}
                </div>
              );
            })}
            {zohoPending.map((r) => (
              <div key={`zp-${r.email}-${r.id}`} className="ap-lrow ap-lrow-zoho">
                <Avatar name={r.name} pic={byEmail.get(r.email)?.pic} size={40} />
                <span className="ap-lrow-text">
                  <b>{r.name} · {r.type}</b>
                  <span className="ap-xs">{range(r.from, r.to)} · {r.days} day{r.days === 1 ? "" : "s"} · Decides in Zoho People</span>
                </span>
                <span className="ap-tag" style={{ background: "#FFDDB0", color: "#4A2800" }}>Zoho pending</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="ap-card ap-none">
            <span className="ap-none-tick" aria-hidden="true">✓</span>
            <span><b>No pending leave requests</b><span className="ap-xs" style={{ display: "block" }}>Requests from Zoho People sync automatically; in-app requests appear here.</span></span>
          </div>
        )}
      </section>

      <section aria-labelledby="ap-bal-h" className="ap-lsec">
        <div className="ap-lsec-head">
          <h2 id="ap-bal-h">Team balances · {overview.data?.year ?? new Date().getFullYear()}</h2>
          <input type="search" className="ap-field ap-lsearch" aria-label="Search leave balances" placeholder="Search employee" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="ap-card ap-list">
          {!overview.data ? <Loading what="leave balances" error={overview.error} onRetry={() => overview.refetch()} /> : balances.map((p) => {
            const bal = displayBalances(p.summary);
            const extra = (p.summary.zoho?.data?.extraBalances ?? []).filter((e) => e.remaining !== null);
            const joinedOn = p.joinedOn ?? p.zohoProfile?.joinedOn ?? null;
            return (
              <button key={p.email} type="button" className="ap-brow" aria-current={selected === p.email || undefined} onClick={() => onPick(p.email)}>
                <Avatar name={p.name} pic={byEmail.get(p.email)?.pic} size={36} />
                <span className="ap-lrow-text">
                  <b>{p.name}</b>
                  <span className="ap-xs" style={{ color: joinedOn ? undefined : "#8A4A00" }}>{joinedOn ? `Joined ${joined(joinedOn)}` : "Joining date missing"} · {bal.fromZoho ? "Zoho snapshot" : "App requests"}</span>
                </span>
                <span className="ap-btags">
                  {bal.rows.map((l) => <span key={l.type} className="ap-tag ap-tag-bal">{l.type.toUpperCase()}: <b>{l.remaining ?? "—"}</b></span>)}
                  {extra.map((l) => <span key={l.id} className="ap-tag ap-tag-bal">{l.code ?? l.name}: <b>{l.remaining}</b></span>)}
                </span>
                <span aria-hidden="true" style={{ color: "#41474D" }}>›</span>
              </button>
            );
          })}
          {overview.data && balances.length === 0 && <p className="ap-empty">No matching employees.</p>}
        </div>
      </section>

      {history.length > 0 && (
        <section aria-labelledby="ap-hist-h" className="ap-lsec">
          <h2 id="ap-hist-h" className="ap-lsec-title">Recent leave decisions</h2>
          <div className="ap-card ap-list">
            {history.map((r) => (
              <div key={r.id} className="ap-lrow">
                <span className="ap-lrow-text">
                  <b>{nameOf(r.email)} · {(r.leaveType ?? "Leave").toUpperCase()} ({r.halfDay ? "half day" : `${r.days} day${r.days === 1 ? "" : "s"}`})</b>
                  <span className="ap-xs">{range(r.startDate, r.endDate)}{r.decidedBy ? ` · Decided by ${nameOf(r.decidedBy)}` : ""}{r.decisionNote ? ` · “${r.decisionNote}”` : ""}</span>
                </span>
                <span className="ap-tag" style={r.status === "approved" ? { background: "#CDEBD6", color: "#0B3D1F" } : { background: "#EBEEF4", color: "#41474D" }}>{r.status}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
