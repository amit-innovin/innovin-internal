"use client";
// People (boards PeoplePhone / PeopleDesktop): everyone at Innovin, where they are today and their
// usual days, grouped by team or A–Z. Tap someone for their profile and Say hi (a sheet on phones,
// docked on the right from 1100px). Filter, grouping and who's open live in the URL.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Avatar, QueryState } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { Sheet } from "@/components/m3/sheet";
import { useMinWidth } from "@/components/m3/use-min-width";
import { Composer } from "@/components/feed/composer";
import { Profile, StatusTag } from "@/components/people/profile";
import type { DirectoryPerson } from "@/lib/around";
import { SHOWS, emptyText, filterPeople, firstName, groupPeople, parseShow, rowLine, type Show } from "@/lib/people";
import { useDays, useDirectory, useWave } from "@/lib/queries";

export function PeoplePage() {
  const dir = useDirectory();
  const days = useDays();
  const wave = useWave();
  const wide = useMinWidth(1100);
  const params = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();
  const [text, setText] = useState("");
  const [kudosFor, setKudosFor] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const show = parseShow(params.get("show"));
  const byTeam = params.get("group") !== "az";
  const openEmail = params.get("person");

  const setParam = (key: string, value: string | null) => {
    const qp = new URLSearchParams(params.toString());
    if (value === null) qp.delete(key);
    else qp.set(key, value);
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const pickShow = (s: Show) => setParam("show", s === "all" ? null : s);
  const setByTeam = (team: boolean) => setParam("group", team ? null : "az");
  const open = (p: DirectoryPerson | null) => setParam("person", p && !p.me ? p.email : null);

  const people = useMemo(() => dir.data?.people ?? [], [dir.data]);
  const list = filterPeople(people, show, text);
  const groups = groupPeople(list, byTeam);
  const person = people.find((p) => p.email === openEmail && !p.me) ?? null;
  const d = days.data;

  // Desktop keys: "/" jumps to search, Esc closes the profile.
  useEffect(() => {
    if (!wide) return;
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || document.querySelector("[role=dialog]")) return;
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, select");
      if (e.key === "/" && !typing) { e.preventDefault(); search.current?.focus(); }
      else if (e.key === "Escape" && openEmail) { e.preventDefault(); open(null); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const canWave = (p: DirectoryPerson) => !!d && d.sayHi && d.me?.mode === "office" && p.today === "office" && !!p.sayHi && d.hiLeft > 0 && !p.me;
  const kudosPeople = people.filter((p) => !p.me).map((p) => ({ email: p.email, name: p.name }));

  const grouping = wide ? (
    <span className="pp-seg" role="group" aria-label="Group people">
      <button type="button" aria-pressed={byTeam} onClick={() => setByTeam(true)}>By team</button>
      <button type="button" aria-pressed={!byTeam} onClick={() => setByTeam(false)}>A–Z</button>
    </span>
  ) : (
    <button type="button" className="pp-flip" onClick={() => setByTeam(!byTeam)} aria-label={byTeam ? "Show A to Z" : "Show by team"}>{byTeam ? "A–Z" : "By team"}</button>
  );

  return (
    <div className="m3 m3-page m3-today pp" data-wide={wide || undefined}>
      <div className="pp-grid">
        <section className="pp-master" aria-label="People">
          <PageHead eyebrow="Around the office" title="People" back="/browse" actions={grouping} />
          <div className="pp-search">
            <Search size={18} strokeWidth={2} aria-hidden="true" />
            <input ref={search} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or team" aria-label="Search by name or team" />
            {wide && <kbd className="pp-kbd" aria-hidden="true">/</kbd>}
          </div>
          <div className="pp-chips" role="group" aria-label="Show">
            {SHOWS.map(([id, label]) => <button key={id} type="button" className="pp-chip" aria-pressed={show === id} onClick={() => pickShow(id)}>{label}</button>)}
          </div>
          {!dir.data ? <QueryState error={dir.error} onRetry={() => dir.refetch()} what="people" /> : groups.length === 0 ? (
            <div className="pp-empty" role="status">{wide && <span aria-hidden="true" style={{ fontSize: 30 }}>🐾</span>}<span>{emptyText(show, text)}</span></div>
          ) : (
            <div className="pp-groups">
              {groups.map((g) => (
                <div key={g.title} role="group" aria-label={g.title}>
                  <h2 className="pp-gh">{g.title.toUpperCase()}</h2>
                  <ul className="pp-list">
                    {g.people.map((p) => {
                      const sent = d?.sent[p.email];
                      const selected = wide && p.email === openEmail;
                      return (
                        <li key={p.email} className="pp-row" data-selected={selected || undefined} data-me={p.me || undefined}>
                          <button type="button" className="pp-row-btn" disabled={p.me} aria-pressed={wide ? selected : undefined}
                            aria-label={`${p.name}${p.me ? ", you" : ""}${p.today ? `, ${p.today === "office" ? "in office" : p.today === "remote" ? "remote" : "on leave"}` : ""}`}
                            onClick={() => open(p)}>
                            <span className="pp-av"><Avatar name={p.name} pic={p.pic} size={wide ? 42 : 44} />{p.today && <span className="pp-dot" data-st={p.today} aria-hidden="true" />}</span>
                            <span className="hm-grow" style={{ minWidth: 0 }}>
                              <b className="pp-name">{p.name}{p.me && " · You"}</b>
                              <span className="hm-xs hm-ellipsis">{rowLine(p, byTeam)}</span>
                            </span>
                          </button>
                          {wide && canWave(p) && (
                            <button type="button" className="pp-qw" disabled={!!sent} title={`Wave at ${firstName(p.name)}`}
                              aria-label={sent ? `${firstName(p.name)}: ${sent}` : `Wave at ${firstName(p.name)}`}
                              onClick={() => { open(p); if (!sent) wave({ email: p.email, name: firstName(p.name) }); }}>{sent ? "✓ Said hi" : "👋 Wave"}</button>
                          )}
                          <StatusTag today={p.today} />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {wide && (
          <aside className="pp-detail" aria-label={person ? person.name : "Profile"}>
            {person && d ? (
              <div className="hm-card pp-panel" key={person.email}>
                <Profile person={person} days={d} wide onClose={() => open(null)} onKudos={() => setKudosFor(person.email)} />
              </div>
            ) : (
              <div className="hm-card pp-pick"><span aria-hidden="true" style={{ fontSize: 34 }}>👋</span><b>Pick someone</b><span className="hm-xs">Their usual days and Say hi open here.</span></div>
            )}
          </aside>
        )}
      </div>

      {!wide && (
        <Sheet open={!!person && !!d && !kudosFor} onClose={() => open(null)} label={person?.name ?? "Profile"}>
          {person && d && <Profile person={person} days={d} wide={false} onKudos={() => setKudosFor(person.email)} />}
        </Sheet>
      )}
      {/* Kudos uses the Feed's composer, already addressed; on phones it replaces the profile sheet. */}
      {kudosFor && <Composer people={kudosPeople} start={{ kind: "kudos", to: kudosFor }} onClose={() => { setKudosFor(null); if (!wide) open(null); }} />}
    </div>
  );
}
