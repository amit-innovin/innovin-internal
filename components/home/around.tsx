"use client";
// Home › In the office (TodayPhone / TodayDesktop). Phone: one row of faces (+N) that opens Who's
// around (In office / Remote / On leave) with a Wave on each face in the office. Desktop: a grid of
// faces; hover shows Wave, a click waves. A wave is held 5 s with Undo. No headcounts: faces only.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useSayHiSetting } from "@/components/home/say-hi";
import type { DaysView } from "@/lib/days";
import { justArrived } from "@/lib/home";
import { useAround, useWave } from "@/lib/queries";

type Person = { email: string; name: string; pic: DaysView["around"]["inToday"]["names"][number]["pic"]; sayHi: boolean };
type Tab = "office" | "remote" | "leave";
const TABS: [Tab, string][] = [["office", "In office"], ["remote", "Remote"], ["leave", "On leave"]];
const FACES = 6;

// Who's in the office, with emails and Say hi flags only when you can wave (the server decides).
const peopleOf = (days: DaysView): Person[] => {
  const { inToday } = days.around;
  return inToday.people.length ? inToday.people : inToday.names.map((n) => ({ email: "", name: n.name, pic: n.pic, sayHi: false }));
};

// Someone who arrived since the last refresh (null on the first look), for "just arrived".
function useArrival(names: string[]) {
  const before = useRef<string[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const key = names.join("|");
  useEffect(() => {
    const list = key ? key.split("|") : [];
    const name = justArrived(before.current, list);
    before.current = list;
    if (name) setFresh(name);
  }, [key]);
  return fresh;
}

export function Around({ days, wide }: { days: DaysView; wide: boolean }) {
  const people = peopleOf(days);
  const fresh = useArrival(people.map((p) => p.name));
  const wave = useWave();
  const [open, setOpen] = useState(false);
  const inOffice = days.me?.mode === "office";
  const canWave = (p: Person) => days.sayHi && inOffice && p.sayHi && !!p.email;
  const waveAt = (p: Person) => { if (canWave(p) && !days.sent[p.email]) wave({ email: p.email, name: p.name }); };

  if (wide) {
    return (
      <section aria-labelledby="hm-office" className="hm-card">
        <div className="hm-sech hm-sech-in">
          <h2 id="hm-office">In the office <Live /></h2>
          <Link href="/people" className="hm-link">Everyone ›</Link>
        </div>
        {people.length ? (
          <div className="hm-faces" role="list">
            {people.map((p, i) => {
              const sent = days.sent[p.email];
              const can = canWave(p);
              return (
                <span key={`${p.email || p.name}-${i}`} role="listitem">
                  <button type="button" className="hm-face" data-fresh={p.name === fresh || undefined} disabled={!can || !!sent}
                    aria-label={sent ? `${p.name}: ${sent}` : can ? `Wave at ${p.name}` : p.name} title={can && !sent ? `Wave at ${p.name}` : undefined}
                    onClick={() => waveAt(p)}>
                    <Avatar name={p.name} pic={p.pic} size={46} />
                    <span className="hm-face-name">{p.name}</span>
                    {can && <span className="hm-face-wave" data-sent={!!sent || undefined}>{sent ?? "👋 Wave"}</span>}
                  </button>
                </span>
              );
            })}
          </div>
        ) : <span className="hm-xs" style={{ fontSize: 13 }}>Nobody else has checked in yet.</span>}
        <SayHiHint days={days} />
        {people.some(canWave) && <span className="hm-xs">Hover a face to wave</span>}
      </section>
    );
  }

  const faces = people.slice(0, FACES);
  return (
    <>
      <button type="button" className="hm-tap" onClick={() => setOpen(true)} aria-label="See who's around and wave">
        <span className="hm-grow" style={{ gap: 8 }}>
          <span className="hm-tap-title"><b>In the office</b><Live /></span>
          {faces.length ? (
            <span className="hm-stack" aria-hidden="true">
              {faces.map((p, i) => <Avatar key={`${p.email || p.name}-${i}`} name={p.name} pic={p.pic} size={38} className={p.name === fresh ? "hm-pop" : undefined} />)}
              {people.length > FACES && <span className="hm-more">+{people.length - FACES}</span>}
            </span>
          ) : <span className="hm-xs" style={{ fontSize: 13 }}>Nobody else has checked in yet.</span>}
          <span className="hm-xs">{fresh ? `${fresh} just arrived · tap to wave` : "Tap to see everyone and wave"}</span>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Who's around">
        {open && <WhoIsAround days={days} people={people} fresh={fresh} canWave={canWave} onWave={waveAt} />}
      </Sheet>
    </>
  );
}

function Live() {
  return <span className="hm-livetag"><span aria-hidden="true" />Live</span>;
}

function SayHiHint({ days }: { days: DaysView }) {
  const turnOn = useSayHiSetting();
  if (days.sayHi) return null;
  return (
    <span className="hm-xs" style={{ fontSize: 13 }}>Say hi is off. Turn it on to wave at people.{" "}
      <button type="button" className="hm-link" disabled={turnOn.isPending} onClick={() => turnOn.mutate(true, { onError: (e) => toast.error(e.message) })}>Turn on</button>
    </span>
  );
}

function WhoIsAround({ days, people, fresh, canWave, onWave }: {
  days: DaysView; people: Person[]; fresh: string | null; canWave: (p: Person) => boolean; onWave: (p: Person) => void;
}) {
  const [tab, setTab] = useState<Tab>("office");
  const around = useAround(tab !== "office");
  const others = tab === "office" ? null : around.data?.[tab] ?? null;
  return (
    <>
      <h2 className="hm-sheet-h">Who&apos;s around</h2>
      <div className="hm-chips" role="group" aria-label="Show who's">
        {TABS.map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} className="hm-chip" onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {tab === "office" && <SayHiHint days={days} />}
      {tab === "office" && days.sayHi && days.me?.mode !== "office" && <span className="hm-xs" style={{ fontSize: 13 }}>Check in at the office to wave.</span>}
      <div className="hm-list" role="list">
        {tab === "office" ? (
          people.length ? people.map((p, i) => {
            const sent = days.sent[p.email];
            return (
              <div key={`${p.email || p.name}-${i}`} role="listitem" className="hm-person" data-fresh={p.name === fresh || undefined}>
                <Avatar name={p.name} pic={p.pic} size={40} />
                <span className="hm-grow"><b>{p.name}</b><span className="hm-xs">In the office</span></span>
                {canWave(p) && (
                  <button type="button" className={`hm-btn hm-btn-sm ${sent ? "hm-btn-tonal" : "hm-btn-outlined"}`} disabled={!!sent} aria-label={sent ? `${sent} ${p.name}` : `Wave at ${p.name}`} onClick={() => onWave(p)}>
                    {sent ?? "👋 Wave"}
                  </button>
                )}
              </div>
            );
          }) : <span className="hm-xs hm-empty">Nobody else has checked in yet.</span>
        ) : around.isPending ? <span className="hm-xs hm-empty">Loading…</span>
          : around.isError ? <span className="hm-xs hm-empty">Couldn&apos;t load this. Try again in a moment.</span>
          : others && others.length ? others.map((p, i) => (
            <div key={`${p.name}-${i}`} role="listitem" className="hm-person">
              <Avatar name={p.name} pic={p.pic} size={40} />
              <span className="hm-grow"><b>{p.name}</b><span className="hm-xs">{tab === "remote" ? "Remote today" : "On leave"}</span></span>
            </div>
          )) : <span className="hm-xs hm-empty">{tab === "remote" ? "Nobody is working remotely yet." : "Nobody is on leave today."}</span>}
      </div>
    </>
  );
}
