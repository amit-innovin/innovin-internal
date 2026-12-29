"use client";
// People › a person's profile (PeoplePhone's sheet, PeopleDesktop's docked panel): who they are,
// three facts, Say hi when you can, and kudos. Say hi is held 5 s with Undo (it reaches them).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Avatar } from "@/components/m3";
import type { DirectoryPerson } from "@/lib/around";
import type { DaysView } from "@/lib/days";
import { HI_PER_DAY } from "@/lib/hi";
import {
  HI_OPTIONS, SLOT_LAST, STATUS, earliestSlot, facts, firstName, hhmm, hiState, isInvite, sendLabel, sendingText, slotLabel, suggestedSlot,
} from "@/lib/people";
import { useSayHi } from "@/lib/queries";
import type { HiKind } from "@/lib/types";

const nowMinutesIST = () => {
  const d = new Date(Date.now() + 5.5 * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

export function StatusTag({ today }: { today: DirectoryPerson["today"] }) {
  if (!today) return null;
  return <span className="pp-st" data-st={today}>{STATUS[today]}</span>;
}

export function Profile({ person, days, wide, onClose, onKudos }: {
  person: DirectoryPerson; days: DaysView; wide: boolean; onClose?: () => void; onKudos: () => void;
}) {
  const first = firstName(person.name);
  const state = hiState(person, { sayHi: days.sayHi, inOffice: days.me?.mode === "office", left: days.hiLeft });
  const sent = days.sent[person.email];
  return (
    <div className="pp-profile">
      <div className="pp-prof-head">
        <Avatar name={person.name} pic={person.pic} size={64} />
        <span className="hm-grow" style={{ minWidth: 0 }}>
          <h2 className="pp-prof-name">{person.name}</h2>
          {person.team && <span className="hm-xs" style={{ fontSize: 13 }}>{person.team} team</span>}
        </span>
        <StatusTag today={person.today} />
        {wide && onClose && (
          <button type="button" className="pp-close" onClick={onClose} aria-label="Close" title="Close (Esc)"><X size={16} aria-hidden="true" /></button>
        )}
      </div>
      <dl className="pp-facts">
        {facts(person).map((f) => <div key={f.k} className="pp-fact"><dt className="hm-xs">{f.k}</dt><dd>{f.v}</dd></div>)}
      </dl>

      {state === "ok" && <SayHi person={person} left={days.hiLeft} wide={wide} />}
      {state === "ok" && sent && <span className="hm-xs">✓ Sent today: {sent}</span>}
      {state === "limit" && <div className="pp-note" data-tone="warn">You’ve used all {HI_PER_DAY} Say hi’s for today. More tomorrow. Kudos still works.</div>}
      {state === "me-off" && (
        <div className="pp-note pp-note-row">
          <span className="hm-grow">Your Say hi is off, so you can’t wave or invite, and nobody can wave at you.</span>
          <Link href="/account" className="hm-btn hm-btn-tonal hm-btn-sm">Turn on in Account</Link>
        </div>
      )}
      {state === "not-office" && <div className="pp-note">Say hi is for people in the office today.</div>}
      {state === "they-off" && <div className="pp-note">{first} has Say hi turned off, so waves and invites can&apos;t be sent to them.</div>}

      <button type="button" className="hm-btn pp-kudos" onClick={onKudos}>♥ Send kudos to {first}</button>
    </div>
  );
}

function SayHi({ person, left, wide }: { person: DirectoryPerson; left: number; wide: boolean }) {
  const send = useSayHi();
  const [kind, setKind] = useState<HiKind | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [now, setNow] = useState(nowMinutesIST);
  const [slot, setSlot] = useState(() => suggestedSlot(nowMinutesIST()));
  useEffect(() => { const t = setInterval(() => setNow(nowMinutesIST()), 60_000); return () => clearInterval(t); }, []);
  // A new person starts a fresh choice.
  useEffect(() => { setKind(null); setTime(null); setSlot(suggestedSlot(nowMinutesIST())); }, [person.email]);
  const invite = isInvite(kind);
  const lastOk = slot <= SLOT_LAST && slot >= earliestSlot(now);
  const ready = !!kind && (!invite || (!!time && (time !== "pick" || lastOk)));
  const go = () => {
    if (!ready || !kind) return;
    const t = invite ? (time === "pick" ? hhmm(slot) : time ?? undefined) : undefined;
    send({ email: person.email, name: firstName(person.name), kind, time: t, text: sendingText(kind, firstName(person.name), t) });
    setKind(null);
    setTime(null);
  };
  // Desktop: Enter sends once a choice is ready.
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (!wide || !ready) return;
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "Enter" || e.defaultPrevented || e.isComposing) return;
      // A focused control keeps its own Enter (Send sends, an unchosen option selects), except the option or
      // time you just chose: Enter there sends, as the board's ⏎ hint says.
      const chosen = !!el?.closest(".pp-hi [role=radio][aria-checked=true]");
      if (!chosen && el?.closest("input, textarea, select, a, button, [role=dialog]")) return;
      e.preventDefault();
      goRef.current();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [wide, ready]);
  return (
    <section className="pp-hi" aria-label="Say hi">
      <div className="pp-hi-head"><h3>Say hi</h3><span className="hm-xs" data-low={left <= 2 || undefined}>{left} of {HI_PER_DAY} left today</span></div>
      <div className="pp-hi-grid" role="radiogroup" aria-label="What to send">
        {HI_OPTIONS.map(([k, label, emoji]) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className="pp-hi-opt" data-kind={k} onClick={() => { setKind(k); setTime(null); }}>
            <span className="pp-hi-emoji" aria-hidden="true">{emoji}</span>{label}
          </button>
        ))}
      </div>
      {invite && (
        <div className="pp-when">
          <span className="hm-xs" style={{ fontWeight: 700 }} id={`when-${person.email}`}>When?</span>
          <div className="pp-when-row" role="radiogroup" aria-labelledby={`when-${person.email}`}>
            <button type="button" role="radio" aria-checked={time === "now"} className="pp-chip pp-chip-time" onClick={() => setTime("now")}>Now</button>
            <button type="button" role="radio" aria-checked={time === "30"} className="pp-chip pp-chip-time" onClick={() => setTime("30")}>In 30 min</button>
            {suggestedSlot(now) <= SLOT_LAST && (
              <button type="button" role="radio" aria-checked={time === "pick"} className="pp-chip pp-chip-time" onClick={() => { setTime("pick"); if (slot < earliestSlot(now)) setSlot(suggestedSlot(now)); }}>{slotLabel(slot)}</button>
            )}
          </div>
          {time === "pick" && (
            <div className="pp-step">
              <button type="button" className="hm-btn hm-btn-outlined hm-btn-sm" aria-label="Earlier" disabled={slot - 15 < earliestSlot(now)} onClick={() => setSlot(slot - 15)}>−</button>
              <span aria-live="polite">{slotLabel(slot)}</span>
              <button type="button" className="hm-btn hm-btn-outlined hm-btn-sm" aria-label="Later" disabled={slot + 15 > SLOT_LAST} onClick={() => setSlot(slot + 15)}>+</button>
            </div>
          )}
        </div>
      )}
      <button type="button" className="hm-btn hm-btn-filled hm-btn-lg" disabled={!ready} onClick={go}>
        {sendLabel(kind, time)}{wide && ready && <kbd className="pp-kbd" aria-hidden="true">⏎</kbd>}
      </button>
    </section>
  );
}
