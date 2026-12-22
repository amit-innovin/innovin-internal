"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import { Avatar, QueryState, StatusChip } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { scheduleLabel } from "@/lib/office-days";
import { useDirectory } from "@/lib/queries";
import type { DirectoryPerson, Today } from "@/lib/around";

// People: everyone at Innovin, where they are today (in office, remote, on leave) and their
// usual office days. Names, teams and today only; anything more stays in the admin app.

type Show = "all" | "office" | "remote" | "leave";
const SHOWS: [Show, string][] = [["all", "Everyone"], ["office", "In office"], ["remote", "Remote"], ["leave", "On leave"]];
const parseShow = (v: string | null): Show => (v === "office" || v === "remote" || v === "leave" ? v : "all");
const STATUS: Record<Exclude<Today, null>, { text: string; tone: "success" | "neutral" | "warn" }> = {
  office: { text: "In office", tone: "success" },
  remote: { text: "Remote", tone: "neutral" },
  leave: { text: "On leave", tone: "warn" },
};
const EMPTY: Record<Show, string> = {
  all: "Nobody matches that search.",
  office: "Nobody else is in the office yet.",
  remote: "Nobody is working remotely yet.",
  leave: "Nobody is on leave today.",
};

function Person({ p }: { p: DirectoryPerson }) {
  const usual = p.officeDays.length ? `Usually ${scheduleLabel(p.officeDays).replaceAll(" + ", ", ")}` : null;
  return (
    <li className="m3-card" aria-label={p.name} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px" }}>
      <Avatar name={p.name} pic={p.pic} size={44} />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <b style={{ fontSize: 15 }}>{p.name}{p.me && <span className="m3-small" style={{ fontWeight: 500 }}> · You</span>}</b>
        <span className="m3-small">{[p.team, usual].filter(Boolean).join(" · ") || " "}</span>
      </span>
      {p.today && <StatusChip tone={STATUS[p.today].tone}>{STATUS[p.today].text}</StatusChip>}
    </li>
  );
}

export function PeoplePage() {
  const q = useDirectory();
  const params = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();
  const [text, setText] = useState("");
  const show = parseShow(params.get("show"));
  const pick = (next: Show) => {
    const qp = new URLSearchParams(params.toString());
    if (next === "all") qp.delete("show");
    else qp.set("show", next);
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const needle = text.trim().toLowerCase();
  const list = (q.data?.people ?? []).filter((p) =>
    (show === "all" || (p.today === show && !p.me)) && (!needle || p.name.toLowerCase().includes(needle) || (p.team ?? "").toLowerCase().includes(needle)));
  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead eyebrow="Around the office" title="People" back="/browse" />
      {!q.data ? <QueryState error={q.error} onRetry={() => q.refetch()} what="people" /> : (
        <>
          <section aria-label="Find people" className="td-card" style={{ gap: 12 }}>
            <div style={{ position: "relative" }}>
              <label htmlFor="people-q" className="vh">Search by name or team</label>
              <Search size={20} strokeWidth={1.9} color="#41474D" aria-hidden="true" style={{ position: "absolute", left: 14, top: 12 }} />
              <input id="people-q" type="search" className="m3a-field" style={{ paddingLeft: 44, borderRadius: 22 }} placeholder="Search by name or team" value={text} onChange={(e) => setText(e.target.value)} />
            </div>
            <div role="group" aria-label="Show" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {SHOWS.map(([id, label]) => <button key={id} type="button" className="m3a-chip" aria-pressed={show === id} onClick={() => pick(id)}>{label}</button>)}
            </div>
          </section>
          {list.length === 0 ? <div className="td-card"><span className="m3-small">{needle ? "Nobody matches that search." : EMPTY[show]}</span></div> : (
            <ul aria-label="People" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {list.map((p) => <Person key={p.email} p={p} />)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
