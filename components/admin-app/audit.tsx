"use client";
// Admin › Audit log (board: AdminCommandK): who changed what, newest first. Filters live in the
// URL (about, by, kind, when, q). Rows are grouped by day; a row opens to its note and a link.
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useWorkspaceReplace, WorkspaceLink } from "@/components/m3/workspace-link";
import { AUDIT_KINDS, AUDIT_WHEN, auditSince, auditTime, byLabel, filterAudit, groupByDay, kindLabel, type AuditWhen, type AuditView } from "@/lib/audit-view";
import { useAudit } from "@/lib/queries";
import type { AuditKind } from "@/lib/types";
import { PageHead, Loading, todayIST } from "./ui";
import { useAdminActor } from "./shell";

// Tag colours per kind, from the board.
const TONE: Record<AuditKind, [string, string]> = {
  role: ["#EBDCFF", "#20142F"], exempt: ["#D3E5F5", "#0C1D29"], left: ["#FFDAD6", "#410002"], fix: ["#FFDDB0", "#4A2800"],
  leave: ["#FFD9E2", "#5C1130"], claim: ["#CDEBD6", "#0B3D1F"], owner: ["#CAE6FF", "#001E30"], device: ["#E1E6F0", "#1B2533"],
  speakup: ["#E3E1EC", "#24222F"], feed: ["#FFE0CC", "#5A1F00"], office: ["#DDEFF0", "#00363A"],
};
const AV = ["#CAE6FF", "#CDEBD6", "#EBDCFF", "#FFDDB0", "#FFD9E2"];
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const tint = (email: string) => AV[[...email].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];
// "Open leave ›" from a link's page.
function openLabel(r: AuditView) {
  const page = r.link.split("?")[0];
  if (page.endsWith("/people")) return r.kind === "leave" ? "Open leave" : r.kind === "fix" ? `Open ${r.aboutName ?? "their"}’s month` : `Open ${r.aboutName ?? "person"}`;
  if (page.endsWith("/claims")) return "Open claim";
  if (page.endsWith("/devices")) return "Open device";
  if (page.endsWith("/speak-up")) return r.link.includes("feedback") ? "Open Feedback" : "Open in Speak up";
  return "Open Office";
}

export function AuditPage() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const me = useAdminActor().email;
  const today = todayIST();
  const when = (AUDIT_WHEN.map(([w]) => w).find((w) => w === params.get("when")) ?? "30") as AuditWhen;
  const kind = (AUDIT_KINDS.map(([k]) => k).find((k) => k === params.get("kind")) ?? "all") as AuditKind | "all";
  const about = params.get("about") ?? "";
  const byParam = params.get("by") ?? "";
  const by = byParam === "me" ? me.toLowerCase() : byParam;
  const q = params.get("q") ?? "";
  const [open, setOpen] = useState<string | null>(null);
  // Phone: the chip rows scroll sideways, so keep each picked chip in view.
  const filtersRef = useRef<HTMLElement>(null);
  useEffect(() => {
    filtersRef.current?.querySelectorAll<HTMLElement>('.au-chips [aria-pressed="true"]').forEach((chip) => {
      const row = chip.parentElement!;
      if (row.scrollWidth > row.clientWidth) row.scrollLeft = chip.offsetLeft - row.offsetLeft - 14;
    });
  });
  const audit = useAudit(auditSince(when, today));

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    const qs = next.toString();
    replace(`/admin/audit${qs ? `?${qs}` : ""}`, { scroll: false });
  };
  const anyFilter = !!(about || byParam || kind !== "all" || when !== "30" || q);
  const clear = () => replace("/admin/audit", { scroll: false });

  const search = <input className="m3a-field au-search" type="search" aria-label="Search a name or detail" placeholder="Search a name or detail" value={q} onChange={(e) => set({ q: e.target.value })} />;
  if (!audit.data) return (<div className="au-page"><PageHead title="Audit log" sub="Who changed what, newest first." action={search} /><Loading what="the audit log" error={audit.error} onRetry={() => audit.refetch()} /></div>);

  const rows = filterAudit(audit.data.rows, { about, by, kind, q });
  const people = [...new Map(audit.data.rows.filter((r) => r.about).map((r) => [r.about!, r.aboutName!])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const admins = audit.data.admins.filter((a) => a.email !== me.toLowerCase());
  const chip = (on: boolean, label: string, go: () => void, key?: string) => <button key={key ?? label} type="button" className="m3a-chip au-chip" aria-pressed={on} onClick={go}>{label}</button>;

  return (
    <div className="au-page">
      <PageHead title="Audit log" sub="Who changed what, newest first." action={search} />
      <div className="au-search-phone">{search}</div>
      <div className="au-cols">
        <aside ref={filtersRef} className="m3a-card au-filters" aria-label="Filters">
          <label className="au-fgroup"><span className="au-flabel">About</span>
            <select className="m3a-field au-select" value={about} onChange={(e) => set({ about: e.target.value })}>
              <option value="">Anyone</option>
              {people.map(([email, name]) => <option key={email} value={email}>{name}</option>)}
            </select>
          </label>
          <div className="au-fgroup" role="group" aria-label="Done by"><span className="au-flabel" aria-hidden="true">Done by</span>
            <div className="au-chips">
              {chip(!byParam, "Any admin", () => set({ by: "" }))}
              {chip(byParam === "me", "You", () => set({ by: "me" }))}
              {admins.map((a) => chip(byParam === a.email, a.name, () => set({ by: a.email }), a.email))}
            </div>
          </div>
          <div className="au-fgroup" role="group" aria-label="Kind"><span className="au-flabel" aria-hidden="true">Kind</span>
            <div className="au-chips">
              {chip(kind === "all", "All", () => set({ kind: "" }))}
              {AUDIT_KINDS.map(([k, label]) => chip(kind === k, label, () => set({ kind: k }), k))}
            </div>
          </div>
          <div className="au-fgroup" role="group" aria-label="When"><span className="au-flabel" aria-hidden="true">When</span>
            <div className="au-chips">{AUDIT_WHEN.map(([w, label]) => chip(when === w, label, () => set({ when: w === "30" ? "" : w }), w))}</div>
          </div>
          {anyFilter && <button type="button" className="m3-btn m3-btn-outlined au-clear" onClick={clear}>Clear filters</button>}
        </aside>

        <section className="au-list" aria-label="Changes">
          {groupByDay(rows, today).map((g) => (
            <div key={g.day} className="m3a-card au-day">
              <h2 className="au-dayh">{g.label}</h2>
              {g.rows.map((r) => {
                const isOpen = open === r.id, [bg, fg] = TONE[r.kind];
                return (
                  <div key={r.id} className="au-row" data-open={isOpen || undefined}>
                    <button type="button" className="au-rowbtn" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                      <span className="au-top">
                        <span className="m3-small au-time">{auditTime(r.at)}</span>
                        <span className="au-av" aria-hidden="true" style={{ background: tint(r.by) }}>{initials(r.byName)}</span>
                        <span className="au-what"><b>{byLabel(r, me)}</b> {r.what}</span>
                        <span className="au-tag" style={{ background: bg, color: fg }}>{kindLabel(r.kind)}</span>
                      </span>
                      {(r.from || r.to) && (
                        <span className="au-change">
                          <span className="au-tag au-from"><span className="vh">From </span>{r.from || "—"}</span>
                          <span aria-hidden="true" className="au-arrow">→</span>
                          <span className="au-tag" style={{ background: bg, color: fg }}><span className="vh">to </span>{r.to || "—"}</span>
                        </span>
                      )}
                    </button>
                    {isOpen && (
                      <span className="au-more">
                        <span className="m3-small au-note">{r.note || "No note."}</span>
                        {r.link && <WorkspaceLink href={r.link} className="m3-btn m3-btn-outlined au-open">{openLabel(r)} ›</WorkspaceLink>}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {rows.length === 0 && (
            <div className="m3a-card au-empty">
              <span aria-hidden="true">🗂️</span>
              <b>{anyFilter ? "No changes match these filters" : "No changes yet"}</b>
              {anyFilter && <button type="button" className="m3-btn m3-btn-filled" onClick={clear}>Clear filters</button>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
