"use client";
// Admin › People (board: AdminPeople). Attendance & directory: search, filter chips with counts,
// and the month grid. Tap a day to fix it (a popover; a bottom sheet on a phone); pending fix
// requests ring their day. Picking someone opens their panel (full screen below 1120px).
// The Leaves & balances view lives in leaves-tab.tsx.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Avatar } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { dayKind, modeWord, progressTag, MONTH_NAMES, type DayKind } from "@/lib/admin-people";
import { useAdminOverview, useTeamMonth, type PersonRow, type TeamMonth } from "@/lib/queries";
import { DayFixer, useSaved } from "./day-fixer";
import { isTyping, useInboxKeys, useWide } from "./inbox";
import { LeavesTab } from "./leaves-tab";
import { PersonPanel } from "./person-panel";
import { useTeamDayFix, useTeamFixDecision, type Mode } from "./people-writes";
import { Loading, PageHead, dayLabel, hhmmIST, todayIST } from "./ui";

type Tab = "attendance" | "leaves";
type Filter = "all" | "office" | "remote" | "leave" | "exempt" | "admin" | "left";
const FILTERS: [Filter, string][] = [["all", "Everyone"], ["office", "In office"], ["remote", "Remote"], ["leave", "On leave"], ["exempt", "Exempt"], ["admin", "Admins"], ["left", "Left"]];
const shiftMonth = (month: string, by: number) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const first = (name: string) => name.split(" ")[0];
type TeamPerson = TeamMonth["people"][number];

// Cell look per kind (board: MARK). Future days stay empty.
const DOT: Record<DayKind, [string, string]> = {
  office: ["#006493", "0"], remote: ["#D3E5F5", "1px solid #6BA2C8"], leave: ["#EBDCFF", "1px solid #7D5BA6"],
  closed: ["transparent", "1px dashed #71787E"], none: ["transparent", "1px solid #C1C7CE"], future: ["transparent", "0"],
};
const LEGEND: [string, string, string, string][] = [
  ["Office", "#006493", "0", "none"], ["Remote", "#D3E5F5", "1px solid #6BA2C8", "none"], ["Leave", "#EBDCFF", "1px solid #7D5BA6", "none"],
  ["Closed", "transparent", "1px dashed #71787E", "none"], ["Not marked", "transparent", "1px solid #C1C7CE", "none"], ["Fix requested", "transparent", "1px solid #C1C7CE", "0 0 0 2px #E7A33E"],
];

type Pop = { email: string; date: string; left: number; top: number; above: boolean };

function Grid({ team, people, month, thisMonth, selected, onPick, onMonth, pop, setPop, wide }: {
  team: TeamMonth; people: TeamPerson[]; month: string; thisMonth: string; selected: string | null;
  onPick: (email: string | null) => void; onMonth: (m: string) => void; pop: Pop | null; setPop: (p: Pop | null) => void; wide: boolean;
}) {
  const card = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // A narrow screen opens the month scrolled to today, not to the 1st.
  const todayAt = team.days.findIndex((d) => d.date === team.today);
  useEffect(() => {
    const el = scroller.current;
    if (el && todayAt >= 0) el.scrollLeft = Math.max(0, todayAt * 18 - (el.clientWidth - 184) / 2);
  }, [month, todayAt]);
  const fix = useTeamDayFix(month);
  const decide = useTeamFixDecision(month);
  const [saved, track] = useSaved();
  const monthName = MONTH_NAMES[Number(month.slice(5)) - 1];
  const title = `Office days · ${monthName}${month === thisMonth ? "" : ` ${month.slice(0, 4)}`}`;
  const waiting = team.fixesWaiting;

  const openCell = (e: MouseEvent<HTMLButtonElement>, p: TeamPerson, date: string) => {
    if (pop?.email === p.email && pop.date === date) { setPop(null); return; }
    const box = card.current?.getBoundingClientRect(), cell = e.currentTarget.getBoundingClientRect();
    const width = box?.width ?? 600;
    const left = box ? Math.max(8, Math.min(cell.left - box.left + cell.width / 2 - 145, width - 298)) : 8;
    const above = cell.bottom + 300 > window.innerHeight && cell.top > 320;
    const top = box ? (above ? cell.top - box.top - 6 : cell.bottom - box.top + 6) : 0;
    setPop({ email: p.email, date, left, top, above });
    if (wide) onPick(p.email);
  };

  const popPerson = pop ? team.people.find((p) => p.email === pop.email) : undefined;
  const popDay = pop ? team.days.find((d) => d.date === pop.date) : undefined;
  let fixer = null;
  if (pop && popPerson && popDay) {
    const kind = dayKind(popDay, popPerson.marks[popDay.date]);
    const ask = popPerson.fixes[popDay.date] ?? null;
    const t = popPerson.times[popDay.date];
    const prevMode: Mode = kind === "office" || kind === "remote" ? kind : "none";
    const prevTime = t ? hhmmIST(t.checkInAt) : undefined;
    fixer = (
      <DayFixer closeButton={wide} title={`${dayLabel(popDay.date)} · ${popPerson.name}`} kind={kind} closed={popDay.closed} saved={saved.fx ?? ""} first={first(popPerson.name)} ask={ask}
        onClose={() => setPop(null)}
        onSet={(mode) => void track("fx", () => fix({
          email: popPerson.email, date: popDay.date, mode, checkInTime: prevMode !== "none" ? prevTime : undefined,
          prev: { mode: prevMode, checkInTime: prevTime }, text: `${dayLabel(popDay.date)} → ${modeWord(mode === "none" ? null : mode)} for ${first(popPerson.name)}`,
        }))}
        onApprove={() => ask && decide({ id: ask.id, email: popPerson.email, date: popDay.date, action: "approve", to: ask.to, text: `Approving ${first(popPerson.name)}’s fix for ${dayLabel(popDay.date)}…` })}
        onDecline={(note) => ask && decide({ id: ask.id, email: popPerson.email, date: popDay.date, action: "decline", to: ask.to, note, text: "Declining with your note…" })} />
    );
  }

  return (
    <section ref={card} aria-labelledby="ap-grid-h" className="ap-card ap-grid-card">
      <div className="ap-grid-head">
        <h2 id="ap-grid-h">{title}</h2>
        {waiting > 0 && <Link href="/admin/review?q=fix&from=people" className="ap-fixlink">{waiting} fix request{waiting === 1 ? "" : "s"} waiting ›</Link>}
        <button type="button" className="ap-mbtn" aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>‹</button>
        <button type="button" className="ap-mbtn" aria-label="Next month" disabled={month >= thisMonth} onClick={() => onMonth(shiftMonth(month, 1))}>›</button>
      </div>
      <div className="ap-grid-scroll" ref={scroller}>
        <table className="ap-grid">
          <thead>
            <tr>
              <th scope="col" className="ap-name-col"><span className="vh">Person</span></th>
              {team.days.map((d) => {
                const dt = new Date(`${d.date}T00:00:00Z`);
                return (
                  <th key={d.date} scope="col" data-today={d.date === team.today || undefined}>
                    <span aria-hidden="true">{"SMTWTFS"[dt.getUTCDay()]}<br />{dt.getUTCDate()}</span>
                    <span className="vh">{dayLabel(d.date)}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const on = p.email === selected;
              const prog = progressTag(p.office, p.target, p.exempt);
              const hasFix = Object.keys(p.fixes).length > 0;
              return (
                <tr key={p.email} data-on={on || undefined}>
                  <th scope="row" className="ap-name-col">
                    <button type="button" className="ap-name" aria-pressed={on} onClick={() => { setPop(null); onPick(on ? null : p.email); }}>
                      <span aria-hidden="true"><Avatar name={p.name} pic={p.pic} size={24} /></span>
                      <span className="ap-name-text">{p.name}</span>
                      {hasFix && <span className="ap-fixdot" title="Fix requested"><span className="vh">, fix requested</span></span>}
                      <span className="ap-tag" style={{ background: prog.bg, color: prog.fg }}>{prog.text}</span>
                    </button>
                  </th>
                  {team.days.map((d) => {
                    const kind = dayKind(d, p.marks[d.date]);
                    const ask = p.fixes[d.date];
                    const open = pop?.email === p.email && pop.date === d.date;
                    const [fill, border] = DOT[kind];
                    const tip = `${dayLabel(d.date)}${kind === "future" ? "" : `: ${kind === "closed" ? "Office closed" : modeWord(kind === "none" ? null : kind)}`}${ask ? " · fix requested" : ""}`;
                    const dot = <span className="ap-dot" style={{ background: fill, border, boxShadow: ask ? "0 0 0 2px #E7A33E" : open ? "0 0 0 2px #006493" : "none" }} />;
                    return (
                      <td key={d.date} data-today={d.date === team.today || undefined} data-open={open || undefined}>
                        {kind === "future" ? <span className="ap-cell" title={tip}>{dot}</span> : (
                          <button type="button" className="ap-cell" title={tip} aria-label={`${tip}, ${p.name}`} aria-expanded={open} onClick={(e) => openCell(e, p, d.date)}>{dot}</button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {people.length === 0 && <p className="ap-empty">No one matches. Try another name or filter.</p>}
      <div className="ap-legend">
        {LEGEND.map(([l, fill, border, ring]) => <span key={l}><i style={{ background: fill, border, boxShadow: ring }} />{l}</span>)}
        <span style={{ flex: 1 }} /><span>Tap a day to fix it</span>
      </div>
      {fixer && (wide ? (
        <div className="ap-pop" role="group" aria-label="Fix a day" style={{ left: pop!.left, top: pop!.top, transform: pop!.above ? "translateY(-100%)" : undefined }}>{fixer}</div>
      ) : (
        <Sheet open onClose={() => setPop(null)} label="Fix a day"><div className="ap-pop-sheet">{fixer}</div></Sheet>
      ))}
    </section>
  );
}

export function PeoplePage() {
  const overview = useAdminOverview();
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const wide = useWide();
  const [q, setQ] = useState("");
  const [pop, setPop] = useState<Pop | null>(null);
  const [panelFix, setPanelFix] = useState<string | null>(null);
  const tab: Tab = params.get("tab") === "leaves" ? "leaves" : "attendance";
  const filter = FILTERS.find(([f]) => f === params.get("show"))?.[0] ?? "all";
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
  const pick = (email: string | null) => { setPanelFix(null); setParam("person", email); };

  const all = overview.data?.people ?? [];
  const active = all.filter((p) => !p.left);
  const counts: Record<Filter, number> = {
    all: active.length, office: active.filter((p) => p.today === "office").length, remote: active.filter((p) => p.today === "remote").length,
    leave: active.filter((p) => p.today === "leave").length, exempt: active.filter((p) => p.exempt).length,
    admin: active.filter((p) => p.role === "admin").length, left: all.length - active.length,
  };
  const todayMap = useMemo(() => new Map((overview.data?.people ?? []).map((p) => [p.email, p])), [overview.data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const pass = (p: TeamPerson) => {
      if (filter === "left") return p.left;
      if (p.left) return false;
      if (filter === "all") return true;
      if (filter === "exempt") return p.exempt;
      if (filter === "admin") return p.role === "admin";
      return todayMap.get(p.email)?.today === filter;
    };
    return (team.data?.people ?? []).filter((p) => pass(p) && (!needle || p.name.toLowerCase().includes(needle) || p.email.includes(needle)));
  }, [team.data, q, filter, todayMap]);

  const selected: PersonRow | null = all.find((p) => p.email === selectedEmail) ?? null;
  // j / k walk the people in view (or everyone, when the one picked is filtered out).
  const order = selected && shown.some((p) => p.email === selected.email) ? shown.map((p) => p.email) : (selected?.left ? all : active).map((p) => p.email);
  const at = selected ? order.indexOf(selected.email) : -1;
  const go = (i: number) => { if (i >= 0 && i < order.length) { setPop(null); pick(order[i]); } };

  useInboxKeys((e) => {
    if (e.key === "Escape") {
      if (pop) setPop(null);
      else if (panelFix) setPanelFix(null);
      else if (selected) pick(null);
      else return;
      e.preventDefault();
      return;
    }
    if (isTyping(e.target) || e.metaKey || e.ctrlKey || !selected) return;
    if (e.key === "j") { e.preventDefault(); go(at + 1); }
    if (e.key === "k") { e.preventDefault(); go(at - 1); }
  });

  const pendingLeaves = overview.data?.counts?.pendingLeaves ?? 0;
  const views = (
    <div className="ap-views" role="tablist" aria-label="People views">
      {([["attendance", "Attendance & directory"], ["leaves", pendingLeaves ? `Leaves & balances · ${pendingLeaves}` : "Leaves & balances"]] as [Tab, string][]).map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => { setPop(null); setParam("tab", v === "attendance" ? null : v); }}>{label}</button>
      ))}
    </div>
  );
  const head = <PageHead title="People" eyebrow="" action={views} />;
  if (!overview.data) return <div className="ap-page">{head}<Loading what="people" error={overview.error} onRetry={() => overview.refetch()} /></div>;

  return (
    <div className="ap-page">
      {head}
      <div className="ap-views-phone td-phone-only">{views}</div>
      <div className="m3a-cols">
        <div className="m3a-main">
          {tab === "leaves" ? (
            <LeavesTab people={all} selected={selectedEmail} onPick={(email) => pick(email)} />
          ) : (
            <>
              <section aria-label="Find people" className="ap-card ap-find">
                <div className="ap-search">
                  <span aria-hidden="true">⌕</span>
                  <input type="search" aria-label="Find people" placeholder="Search by name or email" value={q} onChange={(e) => { setPop(null); setQ(e.target.value); }} />
                </div>
                <div className="ap-chips" role="group" aria-label="Filter people">
                  {FILTERS.map(([f, label]) => (
                    <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setPop(null); setParam("show", f === "all" ? null : f); }}>{label} {counts[f]}</button>
                  ))}
                </div>
              </section>
              {team.error ? (
                <section className="ap-card ap-grid-err" role="alert">
                  <span>Couldn’t load office days. Check the connection.</span>
                  <button type="button" className="ap-btn" data-tone="outline" onClick={() => team.refetch()}>Try again</button>
                </section>
              ) : !team.data ? <Loading what="office days" onRetry={() => team.refetch()} /> : (
                <Grid team={team.data} people={shown} month={month} thisMonth={thisMonth} selected={selectedEmail} wide={wide}
                  onPick={pick} pop={pop} setPop={setPop}
                  onMonth={(m) => { setPop(null); setPanelFix(null); setParam("month", m === thisMonth ? null : m); }} />
              )}
            </>
          )}
        </div>

        {selected ? (
          <PersonPanel key={`${selected.email}-${month}`} person={selected} month={month} onClose={() => pick(null)}
            fixDate={panelFix} onFixDate={setPanelFix}
            nav={{ pos: at + 1, total: order.length, prev: at > 0 ? () => go(at - 1) : null, next: at >= 0 && at < order.length - 1 ? () => go(at + 1) : null }} />
        ) : (
          <aside className="m3a-pphint ap-hint" aria-label="Select someone">
            <span aria-hidden="true" className="ap-hint-icon">👥</span>
            <b>Pick an employee</b>
            <span className="ap-xs">View their office &amp; remote calendar, attendance log, leave balances, joining date, steps, and access settings.</span>
          </aside>
        )}
      </div>
    </div>
  );
}
