"use client";
// Admin › People: team attendance grid + full employee directory + Leaves & balances tab.
// Selecting any employee opens PersonPanel with every attendance, check-in/out, leave, and profile control.
import { useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useMemo, useState } from "react";
import { Building2, ChevronLeft, ChevronRight, Laptop, Palmtree, Search, Users } from "lucide-react";
import { Avatar } from "@/components/m3";
import { useAdminOverview, useTeamMonth, type PersonRow, type TeamMonth } from "@/lib/queries";
import { LeavesTab } from "./leaves-tab";
import { PersonPanel } from "./person-panel";
import { Chips, Loading, PageHead, Tabs, dayLabel, timeAMPM, todayIST } from "./ui";

type Tab = "attendance" | "leaves";
type Filter = "all" | "office" | "remote" | "leave" | "exempt" | "admin" | "left";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const shiftMonth = (month: string, by: number) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const MARK: Record<"office" | "remote" | "leave" | "closed" | "out", [string, string, string]> = {
  office: ["#006493", "0", "In office"],
  remote: ["#D3E5F5", "1px solid #6BA2C8", "Remote"],
  leave: ["#EBDCFF", "1px solid #7D5BA6", "On leave"],
  closed: ["transparent", "1px dashed #71787E", "Office closed"],
  out: ["transparent", "1px solid #C1C7CE", "Not in"],
};

function OfficeDays({
  team, people, selected, onPick, month, onMonth,
}: {
  team: TeamMonth | undefined; people: TeamMonth["people"]; selected: string | null; onPick: (email: string) => void; month: string; onMonth: (m: string) => void;
}) {
  const monthName = MONTHS[Number(month.slice(5)) - 1];
  const year = month.slice(0, 4);
  const thisMonth = todayIST().slice(0, 7);
  const heading = year === thisMonth.slice(0, 4) ? `Office days · ${monthName}` : `Office days · ${monthName} ${year}`;
  return (
    <section aria-labelledby="grid-h" className="m3a-card m3a-flush">
      <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "12px 10px 8px 20px" }}>
        <h2 id="grid-h" className="m3-title" style={{ flex: 1 }}>{heading}</h2>
        <button type="button" className="m3-btn m3-btn-text" aria-label="Previous month" style={{ width: 40, height: 40, borderRadius: 20, padding: 0 }} onClick={() => onMonth(shiftMonth(month, -1))}><ChevronLeft size={20} aria-hidden="true" /></button>
        <button type="button" className="m3-btn m3-btn-text" aria-label="Next month" style={{ width: 40, height: 40, borderRadius: 20, padding: 0 }} disabled={month >= thisMonth} onClick={() => onMonth(shiftMonth(month, 1))}><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      {!team ? <div style={{ padding: "8px 20px 20px" }}><span className="m3-small">Loading the month…</span></div> : (
        <div className="td-hscroll" style={{ position: "relative" }}>
          <table style={{ borderCollapse: "collapse", width: "max-content", minWidth: "100%" }}>
            <thead>
              <tr>
                <th scope="col" className="m3a-sticky" style={{ background: "var(--m3-surface)", textAlign: "left", padding: "6px 12px 8px 20px" }}><span className="vh">Person</span></th>
                {team.days.map((d) => {
                  const dt = new Date(`${d.date}T00:00:00Z`);
                  return (
                    <th key={d.date} scope="col" style={{ width: 34, padding: "6px 0 8px", textAlign: "center", fontSize: 12, lineHeight: "16px", fontWeight: 600, color: d.date === team.today ? "var(--m3-primary)" : "var(--m3-on-surface-variant)" }}>
                      <span aria-hidden="true" style={{ display: "block", fontSize: 11, fontWeight: 500 }}>{"SMTWTFS"[dt.getUTCDay()]}</span>
                      <span aria-hidden="true">{dt.getUTCDate()}</span>
                      <span className="vh">{dayLabel(d.date)}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const on = p.email === selected;
                const bg = on ? "#E8F1FA" : "var(--m3-surface)";
                const progress = p.exempt ? `${p.office}d` : p.target !== null ? `${p.office}/${p.target}` : `${p.office}d`;
                return (
                  <tr key={p.email} className="m3a-trow" data-selected={on ? "true" : undefined} style={{ background: bg }}>
                    <th scope="row" className="m3a-sticky" style={{ background: bg, padding: 0, textAlign: "left" }}>
                      <button type="button" aria-current={on ? "true" : undefined} onClick={() => onPick(p.email)}
                        style={{ border: 0, background: "transparent", width: "100%", minHeight: 50, padding: "6px 10px 6px 20px", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: "var(--m3-on-surface)", textAlign: "left", whiteSpace: "nowrap", cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
                        <span aria-hidden="true"><Avatar name={p.name} size={26} /></span>
                        <span style={{ flex: 1 }}>{p.name}</span>
                        <span aria-hidden="true" className="m3-small" style={{ fontWeight: 600, background: "#EEF3F8", color: "#181C20", padding: "2px 7px", borderRadius: 8 }}>{progress}</span>
                        <ChevronRight size={14} aria-hidden="true" style={{ opacity: on ? 1 : 0.35, flex: "none" }} />
                      </button>
                    </th>
                    {team.days.map((d) => {
                      const kind = d.closed ? "closed" : d.future ? null : p.marks[d.date] ?? "out";
                      const [fill, border, label] = kind ? MARK[kind] : ["transparent", "0", ""];
                      const tm = p.times?.[d.date];
                      const tip = tm ? `${dayLabel(d.date)}: ${label} (${timeAMPM(tm.checkInAt)}${tm.checkOutAt ? ` – ${timeAMPM(tm.checkOutAt)}` : ""})` : label ? `${dayLabel(d.date)}: ${label}` : undefined;
                      return (
                        <td key={d.date} style={{ textAlign: "center", padding: 0 }} title={tip}>
                          <span aria-hidden="true" style={{ display: "inline-block", width: 14, height: 14, borderRadius: 7, boxSizing: "border-box", background: fill, border }} />
                          {label && <span className="vh">{dayLabel(d.date)}: {label}</span>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {team && people.length === 0 && <p className="m3-body" style={{ margin: 0, padding: "16px 20px", color: "var(--m3-on-surface-variant)" }}>No one matches. Try another name or filter.</p>}
      <div className="m3-small m3a-topline" style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", padding: "12px 20px 14px", background: "#FAFBFD" }}>
        <span className="m3a-key"><i style={{ background: "#006493" }} />In office</span>
        <span className="m3a-key"><i style={{ background: "#D3E5F5", border: "1px solid #6BA2C8" }} />Remote</span>
        <span className="m3a-key"><i style={{ background: "#EBDCFF", border: "1px solid #7D5BA6" }} />Leave</span>
        <span className="m3a-key"><i style={{ border: "1px dashed #71787E" }} />Closed</span>
        <span className="m3a-key"><i style={{ border: "1px solid #C1C7CE" }} />Not in</span>
      </div>
    </section>
  );
}

export function PeoplePage() {
  const overview = useAdminOverview();
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const [q, setQ] = useState("");
  const tab: Tab = params.get("tab") === "leaves" ? "leaves" : "attendance";
  const filter = (["all", "office", "remote", "leave", "exempt", "admin", "left"] as const).find((f) => f === params.get("show")) ?? "all";
  const thisMonth = todayIST().slice(0, 7);
  const asked = params.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
  const team = useTeamMonth(month);
  const selectedEmail = params.get("person");

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key); else next.set(key, value);
    replace(`/admin/people${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const todayMap = useMemo(() => new Map((overview.data?.people ?? []).map((p) => [p.email, p])), [overview.data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const pass = (p: TeamMonth["people"][number]) => {
      if (filter === "left") return p.left;
      if (p.left) return false;
      if (filter === "all") return true;
      if (filter === "exempt") return p.exempt;
      if (filter === "admin") return p.role === "admin";
      const meta = todayMap.get(p.email);
      return meta?.today === filter;
    };
    return (team.data?.people ?? []).filter((p) => pass(p) && (!needle || p.name.toLowerCase().includes(needle) || p.email.includes(needle)));
  }, [team.data, q, filter, todayMap]);

  const data = overview.data;
  const head = <PageHead title="People" eyebrow="Admin · Directory & Leave" sub="Attendance logs, check-in/out times, leave balances, and team settings." />;
  if (!data) return <>{head}<Loading what="people" error={overview.error ?? team.error} onRetry={() => { overview.refetch(); team.refetch(); }} /></>;

  const selected: PersonRow | null = data.people.find((p) => p.email === selectedEmail) ?? null;
  const pendingLeaves = data.counts?.pendingLeaves ?? 0;

  return (
    <>
      {head}
      <Tabs label="People views" value={tab} onPick={(t) => setParam("tab", t === "attendance" ? null : t)}
        options={[["attendance", "Attendance & directory"], ["leaves", pendingLeaves ? `Leaves & balances · ${pendingLeaves}` : "Leaves & balances"]]} />

      <div className="m3a-cols">
        <div className="m3a-main">
          {tab === "leaves" ? (
            <LeavesTab people={data.people} onPick={(email) => setParam("person", email)} />
          ) : (
            <>
              <section className="td-pins" aria-label="Team summary">
                <div className="td-pin" style={{ minHeight: 0 }}><span className="m3-small" style={{ fontWeight: 700, color: "var(--m3-primary)", display: "inline-flex", alignItems: "center", gap: 6 }}><Users size={15} aria-hidden="true" />Active</span><span className="td-big">{data.counts?.active ?? data.total}</span></div>
                <div className="td-pin" style={{ minHeight: 0 }}><span className="m3-small" style={{ fontWeight: 700, color: "var(--m3-primary)", display: "inline-flex", alignItems: "center", gap: 6 }}><Building2 size={15} aria-hidden="true" />In office</span><span className="td-big">{data.counts?.office ?? 0}</span></div>
                <div className="td-pin" style={{ minHeight: 0 }}><span className="m3-small" style={{ fontWeight: 700, color: "#0C1D29", display: "inline-flex", alignItems: "center", gap: 6 }}><Laptop size={15} aria-hidden="true" />Remote</span><span className="td-big">{data.counts?.remote ?? 0}</span></div>
                <div className="td-pin" style={{ minHeight: 0 }}><span className="m3-small" style={{ fontWeight: 700, color: "var(--m3-tertiary)", display: "inline-flex", alignItems: "center", gap: 6 }}><Palmtree size={15} aria-hidden="true" />On leave</span><span className="td-big">{data.counts?.leave ?? 0}</span></div>
              </section>

              <section aria-label="Find people" className="m3a-card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ position: "relative" }}>
                  <label htmlFor="p-q" className="vh">Find people</label>
                  <Search size={20} strokeWidth={1.9} color="#41474D" aria-hidden="true" style={{ position: "absolute", left: 14, top: 12 }} />
                  <input id="p-q" type="search" className="m3a-field" style={{ paddingLeft: 44, borderRadius: 22 }} placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <Chips label="Filter people" value={filter} onPick={(f) => setParam("show", f === "all" ? null : f)}
                  options={[["all", "Everyone"], ["office", "In office"], ["remote", "Remote"], ["leave", "On leave"], ["exempt", "Exempt"], ["admin", "Admins"], ["left", "Left"]]} />
              </section>

              {team.error ? (
                <section className="m3a-card"><Loading what="office days" error={team.error} onRetry={() => team.refetch()} /></section>
              ) : (
                <OfficeDays team={team.data} people={shown} selected={selectedEmail} month={month}
                  onPick={(email) => setParam("person", email === selectedEmail ? null : email)}
                  onMonth={(m) => setParam("month", m === thisMonth ? null : m)} />
              )}
            </>
          )}
        </div>

        {selected ? (
          <PersonPanel key={`${selected.email}-${month}`} person={selected} month={month} onClose={() => setParam("person", null)} />
        ) : (
          <aside className="m3a-pphint" aria-label="Select someone">
            <span aria-hidden="true" className="m3-icon m3-tone-secondary" style={{ width: 44, height: 44, borderRadius: 22 }}><Users size={20} strokeWidth={1.9} /></span>
            <span className="m3-title">Pick an employee</span>
            <span className="m3-small">View their check-in/out times, remote &amp; office calendar, leave balances, joining date, steps, and access settings.</span>
          </aside>
        )}
      </div>
    </>
  );
}
