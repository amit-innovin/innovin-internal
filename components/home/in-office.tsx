"use client";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { SayHiSheet, useSayHiSetting } from "@/components/home/say-hi";
import { Sheet } from "@/components/m3/sheet";
import { useHeldSend } from "@/lib/actions";
import { arrivalOrder, newArrivals } from "@/lib/arrivals";
import type { DaysView } from "@/lib/days";
import { live, LIVE_MS } from "@/lib/live";
import { queryKeys, useDirectory } from "@/lib/queries";

// Today's "In the office": who is here right now, kept fresh by polling the directory. A tap opens
// Who's around (office, remote, leave) where people in the office can be waved at. Boards: TodayPhone
// ("In the office" card and the people sheet) and TodayDesktop (faces with names, hover to wave).

const TONES = [["#CAE6FF", "#001E30"], ["#EBDCFF", "#20142F"], ["#CDEBD6", "#0B3D1F"], ["#FFDDB0", "#4A2800"], ["#FFD9E2", "#5C1130"]] as const;
const tone = (i: number) => ({ background: TONES[i % TONES.length][0], color: TONES[i % TONES.length][1] });
const firstOf = (name: string) => name.trim().split(/\s+/)[0] || name;
const ini = (name: string) => firstOf(name).slice(0, 2).toUpperCase();

const subscribeWide = (cb: () => void) => {
  const m = window.matchMedia("(min-width: 768px)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia("(min-width: 768px)").matches, () => false);

type Tab = "office" | "remote" | "leave";
type Person = { email: string; name: string; team: string | null };
type Wave = { email: string; name: string };

export function InOffice({ days }: { days: DaysView }) {
  const dir = useDirectory(live(LIVE_MS.presence));
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const turnOn = useSayHiSetting();
  const qc = useQueryClient();
  const [hiFor, setHiFor] = useState<Wave | null>(null);
  // Arrivals are spotted while rendering (not in an effect): compare each new poll's office list
  // with the previous one. The first load is the baseline, so nobody "just arrived" on page open.
  const [seen, setSeen] = useState<{ data: unknown; ids: string[] | null; arrived: string[]; fresh: string[] }>({ data: null, ids: null, arrived: [], fresh: [] });
  const everyone = dir.data?.people ?? [];
  const office = everyone.filter((p) => p.today === "office" && !p.me);
  const officeIds = office.map((p) => p.email);
  if (dir.data && dir.data !== seen.data) {
    const fresh = seen.ids ? newArrivals(seen.ids, officeIds) : [];
    setSeen({ data: dir.data, ids: officeIds, arrived: [...fresh.slice().reverse(), ...seen.arrived], fresh });
  }
  // Someone new may have turned Say hi on or just checked in: refresh the days view (not polled) so
  // Wave eligibility matches the live list the card is announcing.
  useEffect(() => {
    if (seen.fresh.length) void qc.invalidateQueries({ queryKey: queryKeys.days("current") });
  }, [seen.fresh, qc]);
  const order = arrivalOrder(officeIds, seen.arrived);
  const byEmail = new Map(office.map((p) => [p.email, p]));
  const faces = order.map((id) => byEmail.get(id)!);
  const shown = faces.slice(0, wide ? 10 : 6);
  const more = faces.length - shown.length;
  const newest = seen.fresh.length ? byEmail.get(order.find((id) => seen.fresh.includes(id)) ?? "") : undefined;

  const takers = new Map(days.around.inToday.people.map((p) => [p.email.toLowerCase(), p.sayHi]));
  const canWave = (email: string) => days.sayHi && days.me?.mode === "office" && !!takers.get(email.toLowerCase());
  const waved = (email: string) => !!days.sent[email.toLowerCase()];
  const wave = useHeldSend<Wave, DaysView>({
    feature: "today",
    key: (v) => `wave:${v.email.toLowerCase()}`,
    request: (v) => ({ url: "/api/hi", method: "POST", json: { to: v.email, kind: "wave" } }),
    message: (v) => `Waving at ${firstOf(v.name)}…`,
    queryKey: queryKeys.days("current"),
    apply: (d, v) => (d ? { ...d, sent: { ...d.sent, [v.email.toLowerCase()]: "Waved" } } : d),
  });

  const live_ = <span className="io-live"><span className="io-dot" aria-hidden="true" />Live</span>;
  const waving = days.sayHi && days.me?.mode === "office";
  const line = !faces.length ? "Nobody else has checked in yet." : newest ? `${firstOf(newest.name)} just arrived${waving ? " · tap to wave" : ""}` : waving ? "Tap to see everyone and wave" : "Tap to see who's around";

  return (
    <section aria-label="In the office" className="td-sec">
      <div className="td-sech">
        <h2>In the office {live_}</h2>
        {wide && <Link href="/people" className="m3-btn m3-btn-text">Everyone</Link>}
      </div>
      {dir.isPending ? (
        <div className="td-card"><span className="m3-small">Loading…</span></div>
      ) : dir.isError && !dir.data ? (
        <div className="td-card"><span className="m3-small">Couldn&apos;t load this. Try again in a moment.</span></div>
      ) : wide ? (
        <div className="td-card">
          <div className="io-grid">
            {shown.map((p, i) => (
              <div key={p.email} className={`io-face${seen.fresh.includes(p.email) ? " io-fresh" : ""}`}>
                <button type="button" className="io-face-open" onClick={() => (canWave(p.email) ? setHiFor({ email: p.email, name: firstOf(p.name) }) : setOpen(true))} aria-label={canWave(p.email) ? `Say hi to ${firstOf(p.name)}` : `${firstOf(p.name)}, in the office. See who's in the office`}>
                  <span className="io-ava io-ava-lg" style={tone(i)} aria-hidden="true">{ini(p.name)}</span>
                  <span className="io-name">{firstOf(p.name)}</span>
                </button>
                {canWave(p.email) && (waved(p.email)
                  ? <button type="button" disabled className="io-wave io-waved" aria-label={`Waved at ${firstOf(p.name)}`}>Waved</button>
                  : <button type="button" className="io-wave" aria-label={`Wave at ${firstOf(p.name)}`} onClick={() => wave({ email: p.email, name: p.name })}>👋 Wave</button>)}
              </div>
            ))}
            {more > 0 && <button type="button" className="io-ava io-more" onClick={() => setOpen(true)} aria-label={`${more} more. See who's in the office`}>+{more}</button>}
          </div>
          {(!faces.length || waving) && <span className="m3-small">{faces.length ? "Hover a face to wave · click for Say hi" : line}</span>}
        </div>
      ) : (
        <button type="button" className="td-card io-tap" onClick={() => setOpen(true)} aria-label="See who's in the office">
          <span className="io-faces">
            {shown.map((p, i) => (
              <span key={p.email} className={`io-ava${seen.fresh.includes(p.email) ? " io-fresh" : ""}`} style={{ ...tone(i), marginLeft: i ? -8 : 0 }} aria-hidden="true">{ini(p.name)}</span>
            ))}
            {more > 0 && <span className="io-ava io-more" style={{ marginLeft: -8 }}>+{more}</span>}
          </span>
          <span className="m3-small">{line}</span>
          <ChevronRight size={18} aria-hidden="true" className="io-chev" />
        </button>
      )}
      {hiFor && <SayHiSheet person={hiFor} sentToday={Object.keys(days.sent).length} onClose={() => setHiFor(null)} />}
      <AroundSheet open={open} onClose={() => setOpen(false)} people={everyone.filter((p) => !p.me)} order={order} sayHiOn={days.sayHi}
        canWave={canWave} waved={waved} sayHi={(p) => { setOpen(false); setHiFor({ email: p.email, name: firstOf(p.name) }); }} wave={(p) => wave({ email: p.email, name: p.name })}
        turnOn={{ pending: turnOn.isPending, run: () => turnOn.mutate(true, { onError: (e) => toast.error(e.message) }) }} />
    </section>
  );
}

function AroundSheet({ open, onClose, people, order, sayHiOn, canWave, waved, wave, sayHi, turnOn }: {
  open: boolean; onClose: () => void;
  people: (Person & { today: "office" | "remote" | "leave" | null })[];
  order: string[]; sayHiOn: boolean;
  canWave: (email: string) => boolean; waved: (email: string) => boolean; wave: (p: Person) => void; sayHi: (p: Person) => void;
  turnOn: { pending: boolean; run: () => void };
}) {
  const [tab, setTab] = useState<Tab>("office");
  const rank = new Map(order.map((id, i) => [id, i]));
  const by = (t: Tab) => people.filter((p) => p.today === t).sort((a, b) => (rank.get(a.email) ?? 0) - (rank.get(b.email) ?? 0));
  const lists: Record<Tab, typeof people> = { office: by("office"), remote: by("remote"), leave: by("leave") };
  const tabs: [Tab, string][] = [["office", "In office"], ["remote", "Remote"], ["leave", "On leave"]];
  const rows = lists[tab];
  const empty = tab === "office" ? "Nobody else has checked in yet." : tab === "remote" ? "Nobody is working remotely yet." : "Nobody is on leave today.";
  const label = tab === "office" ? "In the office" : tab === "remote" ? "Working remotely" : "On leave";
  return (
    <Sheet open={open} onClose={onClose} label="Who's around">
      <h2 className="m3-title" style={{ fontSize: 22, lineHeight: "28px" }}>Who&apos;s around</h2>
      <div role="group" aria-label="Show who's" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {tabs.map(([id, text]) => (
          <button key={id} type="button" className="m3a-chip" aria-pressed={tab === id} onClick={() => setTab(id)}>{text} {lists[id].length}</button>
        ))}
      </div>
      {rows.length ? (
        <div role="list" aria-label={label} className="io-rows">
          {rows.map((p, i) => (
            <div key={p.email} role="listitem" className="io-row">
              {tab === "office" && canWave(p.email) ? (
                <button type="button" className="io-who-open" aria-label={`Say hi to ${firstOf(p.name)}`} onClick={() => sayHi(p)}>
                  <span className="io-ava io-ava-md" style={tone(i)} aria-hidden="true">{ini(p.name)}</span>
                  <span className="io-who"><b>{firstOf(p.name)}</b>{(tab === "office" ? p.team : tab === "remote" ? "Remote today" : "On leave") && <span className="m3-small" style={{ display: "block" }}>{tab === "office" ? p.team : tab === "remote" ? "Remote today" : "On leave"}</span>}</span>
                </button>
              ) : (
                <>
                  <span className="io-ava io-ava-md" style={tone(i)} aria-hidden="true">{ini(p.name)}</span>
                  <span className="io-who"><b>{firstOf(p.name)}</b>{(tab === "office" ? p.team : tab === "remote" ? "Remote today" : "On leave") && <span className="m3-small" style={{ display: "block" }}>{tab === "office" ? p.team : tab === "remote" ? "Remote today" : "On leave"}</span>}</span>
                </>
              )}
              {tab === "office" && canWave(p.email) && (waved(p.email)
                ? <button type="button" disabled className="m3-btn m3-btn-tonal io-wave-btn" aria-label={`Waved at ${firstOf(p.name)}`}>Waved</button>
                : <button type="button" className="m3-btn m3-btn-outlined io-wave-btn" aria-label={`Wave at ${firstOf(p.name)}`} onClick={() => wave(p)}>👋 Wave</button>)}
            </div>
          ))}
        </div>
      ) : <span className="m3-small">{empty}</span>}
      {tab === "office" && !sayHiOn && (
        <span className="m3-small">Say hi is off. Turn it on to wave at people and get invites.{" "}
          <button type="button" className="m3-btn m3-btn-text" style={{ height: 30, padding: "0 4px" }} disabled={turnOn.pending} onClick={turnOn.run}>Turn on</button>
        </span>
      )}
    </Sheet>
  );
}
