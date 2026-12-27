"use client";
// Admin › People › Leaves & balances: pending leave approvals first, then all employee balances
// (CL / SL / EL / FL + Earned eligibility + Zoho sync state) and recent leave history.
import Link from "next/link";
import { useMemo, useState } from "react";
import { CheckCircle2, ChevronRight, Palmtree, Search } from "lucide-react";
import { Avatar } from "@/components/m3";
import { displayBalances } from "@/lib/leave";
import { useAllAway, useDecideAway, useLeaveOverview, type PersonRow } from "@/lib/queries";
import { Loading, dayLabel, useSnack } from "./ui";

const LEAVE_SHORT: Record<string, string> = { cl: "CL", sl: "SL", el: "EL", fl: "FL" };

export function LeavesTab({ people, onPick }: { people: PersonRow[]; onPick: (email: string) => void }) {
  const overview = useLeaveOverview();
  const away = useAllAway();
  const decide = useDecideAway();
  const snack = useSnack();
  const [q, setQ] = useState("");

  const byEmail = useMemo(() => new Map(people.map((p) => [p.email, p])), [people]);
  const pending = (away.data ?? []).filter((a) => a.type === "leave" && a.status === "pending");
  const history = (away.data ?? []).filter((a) => a.type === "leave" && a.status !== "pending").slice(0, 15);

  if (!overview.data) return <Loading what="leave balances" error={overview.error} onRetry={() => overview.refetch()} />;

  const needle = q.trim().toLowerCase();
  const filteredPeople = overview.data.people.filter((p) => {
    const meta = byEmail.get(p.email);
    if (meta?.left) return false;
    return !needle || p.name.toLowerCase().includes(needle) || p.email.includes(needle);
  });
  const zohoPending = overview.data.people.flatMap((p) =>
    (p.summary.zoho?.data?.pending ?? []).map((row) => ({ email: p.email, name: p.name, ...row })),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      {/* Priority 1: Pending leave requests */}
      <section aria-label="Pending leave requests" className="td-sec">
        <div className="td-sech">
          <h2 style={{ color: pending.length + zohoPending.length ? "var(--m3-tertiary)" : "var(--m3-on-surface)" }}>
            Pending approvals {pending.length + zohoPending.length > 0 && `· ${pending.length + zohoPending.length}`}
          </h2>
          {pending.length > 0 && <Link href="/admin/review?q=leave&from=people" className="m3-btn m3-btn-tonal" style={{ height: 36 }}>Review one by one ›</Link>}
        </div>
        {pending.length > 0 || zohoPending.length > 0 ? (
          <div className="m3a-card m3a-flush">
            <ul className="m3a-list">
              {pending.map((r) => {
                const person = byEmail.get(r.email);
                const name = person?.name ?? r.email;
                return (
                  <li key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", flexWrap: "wrap" }}>
                    <Avatar name={name} pic={person?.pic} size={40} />
                    <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{name} · {r.leaveType?.toUpperCase() ?? "Leave"}</div>
                      <div className="m3-small">
                        {r.startDate === r.endDate ? dayLabel(r.startDate) : `${dayLabel(r.startDate)} – ${dayLabel(r.endDate)}`} · {r.halfDay ? "Half day" : `${r.days} day${r.days === 1 ? "" : "s"}`}
                      </div>
                      {r.reason && <div className="m3-small" style={{ color: "var(--m3-on-surface)" }}>“{r.reason}”</div>}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button type="button" className="m3-btn m3-btn-filled" style={{ height: 36, padding: "0 14px" }} disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: r.id, status: "approved" }, { onSuccess: () => snack(`Approved ${name}'s leave`), onError: (e) => snack(e.message) })}>Approve</button>
                      <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 36, padding: "0 14px" }} disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: r.id, status: "rejected" }, { onSuccess: () => snack(`Rejected ${name}'s leave`), onError: (e) => snack(e.message) })}>Reject</button>
                    </div>
                  </li>
                );
              })}
              {zohoPending.map((r) => (
                <li key={`zp-${r.email}-${r.id}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", flexWrap: "wrap" }}>
                  <Avatar name={r.name} pic={byEmail.get(r.email)?.pic} size={40} />
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{r.name} · {r.type}</div>
                    <div className="m3-small">
                      {r.from === r.to ? dayLabel(r.from) : `${dayLabel(r.from)} – ${dayLabel(r.to)}`} · {r.days} day{r.days === 1 ? "" : "s"} · Decides in Zoho People
                    </div>
                  </div>
                  <span className="m3a-tag" style={{ background: "#FFDDB0", color: "#4A2800" }}>Zoho pending</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="td-card" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <span className="m3-icon m3-tone-success" aria-hidden="true"><CheckCircle2 size={20} /></span>
            <span className="td-grow"><b>No pending leave requests</b><span className="m3-small">Requests from Zoho People sync automatically; in-app requests appear here.</span></span>
          </div>
        )}
      </section>

      {/* Priority 2: Team Leave Balances */}
      <section aria-label="Employee leave balances" className="td-sec">
        <div className="td-sech" style={{ flexWrap: "wrap" }}>
          <h2>Team balances · {overview.data.year}</h2>
          <div style={{ position: "relative", minWidth: 220, flex: "0 1 280px" }}>
            <label htmlFor="lv-q" className="vh">Search leave balances</label>
            <Search size={18} aria-hidden="true" color="#41474D" style={{ position: "absolute", left: 12, top: 11 }} />
            <input id="lv-q" type="search" className="m3a-field" style={{ height: 40, paddingLeft: 38, borderRadius: 20 }} placeholder="Search employee" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="m3a-card m3a-flush">
          {filteredPeople.map((p) => {
            const bal = displayBalances(p.summary);
            const extra = (p.summary.zoho?.data?.extraBalances ?? []).filter((e) => e.remaining !== null);
            const effectiveJoined = p.joinedOn ?? p.zohoProfile?.joinedOn ?? null;
            return (
              <button key={p.email} type="button" className="m3a-roster-row"
                onClick={() => onPick(p.email)}>
                <Avatar name={p.name} pic={byEmail.get(p.email)?.pic} size={40} />
                <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{p.name}</div>
                  <div className="m3-small">
                    {effectiveJoined ? `Joined ${dayLabel(effectiveJoined)}` : "Joining date missing"} · {bal.source}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {bal.rows.map((l) => (
                    <span key={l.type} className="m3a-tag" style={{ background: "#F1F4FA", color: "#181C20" }}>
                      {LEAVE_SHORT[l.type] ?? l.type.toUpperCase()}: <b style={{ marginLeft: 3 }}>{l.remaining ?? "—"}</b>
                    </span>
                  ))}
                  {extra.map((l) => (
                    <span key={l.id} className="m3a-tag" style={{ background: "#F1F4FA", color: "#181C20" }}>
                      {l.code ?? l.name}: <b style={{ marginLeft: 3 }}>{l.remaining}</b>
                    </span>
                  ))}
                </div>
                <ChevronRight size={18} color="var(--m3-on-surface-variant)" aria-hidden="true" style={{ flex: "none" }} />
              </button>
            );
          })}
          {filteredPeople.length === 0 && (
            <div style={{ padding: "18px 20px", display: "flex", alignItems: "center", gap: 10, color: "var(--m3-on-surface-variant)" }}>
              <Palmtree size={18} aria-hidden="true" />
              <span className="m3-body">No matching employees.</span>
            </div>
          )}
        </div>
      </section>

      {/* Priority 3: Recent Decisions */}
      {history.length > 0 && (
        <section aria-label="Recent leave history" className="td-sec">
          <div className="td-sech"><h2>Recent leave decisions</h2></div>
          <div className="m3a-card m3a-flush">
            <ul className="m3a-list">
              {history.map((r) => {
                const name = byEmail.get(r.email)?.name ?? r.email;
                return (
                  <li key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 18px", flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div style={{ fontWeight: 600 }}>{name} · {r.leaveType?.toUpperCase() ?? "Leave"} ({r.days}d)</div>
                      <div className="m3-small">{r.startDate === r.endDate ? dayLabel(r.startDate) : `${dayLabel(r.startDate)} – ${dayLabel(r.endDate)}`}{r.decidedBy ? ` · Decided by ${r.decidedBy}` : ""}</div>
                    </div>
                    <span className="m3a-tag" style={r.status === "approved" ? { background: "#CDEBD6", color: "#0B3D1F" } : { background: "#EBEEF4", color: "#41474D" }}>{r.status}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
