"use client";
// An event (canvas: EventPhone / EventDesktop). A hero in the event's colour, when and where (add to
// Google Calendar, open in Maps), who's coming by name (Going / Not going / No answer, visible to
// everyone: owner decision, 10 Dec), your answer (instant, with Undo), and what else is on that day.
// Cancelled and past events keep their details but take no answers. From 1100px: two columns.
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, CalendarDays, Check, Link2, MapPin } from "lucide-react";
import { QueryState } from "@/components/m3";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { toast } from "sonner";
import { clashWith, countdown, eventEnd, googleCalendarLink, istDay, mapsLink, overlapMinutes, overlaps } from "@/lib/event-rules";
import { useEvent, useEventList, type EventPerson } from "@/lib/queries";
import { todayIST } from "@/lib/time";
import { useAnswer } from "./actions";
import { catOf, dayTitle, faceBg, initials, timeLabel, timeRange } from "./event-ui";

type Tab = "going" | "notGoing" | "noAnswer";
const ist = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", ...o }).format(new Date(iso));

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  return now;
}

export function EventPage({ id }: { id: string }) {
  const query = useEvent(id);
  const upcoming = useEventList("upcoming");
  const answer = useAnswer(["event", id]);
  const now = useNow();
  const [tab, setTab] = useState<Tab>("going");
  const [copied, setCopied] = useState(false);
  const [party, setParty] = useState(0);
  const e = query.data?.[0];

  if (!query.data) return <div className="m3 m3-page ev-page"><Back /><QueryState error={query.error} onRetry={() => query.refetch()} what="this event" /></div>;
  if (!e) {
    return (
      <div className="m3 m3-page ev-page">
        <Back />
        <section className="ev-card" style={{ gap: 12, alignItems: "flex-start", marginTop: 24 }}>
          <h1 className="ev-h1" style={{ fontSize: 22, lineHeight: "28px" }}>This event isn&apos;t here any more</h1>
          <p className="m3-body" style={{ margin: 0, color: "var(--m3-on-surface-variant)" }}>It may have been removed, or the link is wrong.</p>
          <Link href="/feed/events" className="m3-btn m3-btn-filled">All events</Link>
        </section>
      </div>
    );
  }

  const cat = catOf(e.category);
  const cancelled = !!e.cancelledAt;
  const past = Date.parse(eventEnd(e)) <= now;
  const live = !cancelled && !past;
  const today = todayIST();
  const day = istDay(e.startsAt);
  const others = (upcoming.data ?? []).filter((o) => o.id !== e.id);
  const sameDay = others.filter((o) => istDay(o.startsAt) === day && !o.cancelledAt);
  const goingTo = others.filter((o) => o.answer === "yes" && !o.cancelledAt);
  const url = typeof window === "undefined" ? "" : window.location.href;
  const people = e.people ?? { going: [], notGoing: [], noAnswer: [] };

  const respond = (to: "yes" | "no") => {
    if (e.answer === to) return;
    const clash = to === "yes" ? clashWith({ ...e, cancelled: false }, goingTo.map((g) => ({ ...g, cancelled: false })))?.title : undefined;
    answer({ id: e.id, title: e.title, to, from: e.answer, me: e.me, clash });
    setTab(to === "yes" ? "going" : "notGoing");
    if (to === "yes") setParty((p) => p + 1);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); toast("Link copied. It opens this event."); } catch { /* clipboard blocked: nothing to say */ }
  };

  const hero = (
    <section className="ev-hero" style={{ background: cancelled ? "#E5E8EE" : cat.bg, color: cancelled ? "#41474D" : cat.fg }}>
      <div className="ev-herobar">
        <Back inline />
        <span className="ev-herokick">Event</span>
        <button type="button" className="ev-btn ev-btn-glass" onClick={copy}><Link2 size={16} aria-hidden="true" />{copied ? "Link copied" : "Copy link"}</button>
      </div>
      <div className="ev-heromain">
        <span className="ev-date" aria-hidden="true">
          <span>{ist(e.startsAt, { month: "short" }).toUpperCase()}</span>
          <b>{ist(e.startsAt, { day: "numeric" })}</b>
          <span>{ist(e.startsAt, { weekday: "short" }).toUpperCase()}</span>
        </span>
        <span className="ev-herotext">
          <span className="ev-pill" style={{ background: "rgba(255,255,255,.6)" }}>{cat.label}</span>
          <h1 className="ev-h1" style={{ textDecoration: cancelled ? "line-through" : "none", overflowWrap: "anywhere" }}>{e.title}</h1>
          <span className="ev-countdown">{cancelled ? "Cancelled" : past ? `Happened on ${dayTitle(day, today, true)}` : countdown(e, now)}</span>
        </span>
      </div>
    </section>
  );

  const details = (
    <section className="ev-card" aria-label="When and where">
      <div className="ev-info">
        <Circle><CalendarDays size={20} /></Circle>
        <span className="ev-infotext">
          <b>{ist(e.startsAt, { weekday: "short", day: "numeric", month: "short" }).replace(",", "")}, {timeRange(e.startsAt, eventEnd(e))}</b>
          <span className="ev-xs">{e.inCalendar ? "In your Google Calendar" : live ? "Not in your calendar yet" : ""}</span>
        </span>
        {live && !e.inCalendar && <a className="ev-btn ev-btn-soft" href={googleCalendarLink(e, url)} target="_blank" rel="noreferrer">Add</a>}
      </div>
      {e.location && (
        <a className="ev-info ev-infolink" href={mapsLink(e.location)} target="_blank" rel="noreferrer">
          <Circle><MapPin size={20} /></Circle>
          <span className="ev-infotext"><b>{e.location}</b><span className="ev-xs">Opens in Maps</span></span>
          <span aria-hidden="true">↗</span>
        </a>
      )}
      {e.body && <p className="ev-bodytext">{e.body}</p>}
      <span className="ev-xs">Posted by {e.postedBy}{e.updatedAt ? " · edited" : ""}</span>
    </section>
  );

  const tabs: [Tab, string, string, EventPerson[]][] = [["going", "Going", "#2E7D4F", people.going], ["notGoing", "Not going", "#BA1A1A", people.notGoing], ["noAnswer", "No answer", "#41474D", people.noAnswer]];
  const shown = tabs.find((t) => t[0] === tab)![3];
  const who = !cancelled && (
    <section className="ev-card" aria-labelledby="ev-who">
      <b id="ev-who" className="ev-cardtitle">{past ? "Who went" : "Who's coming"}</b>
      <div role="tablist" aria-label="Answers" className="ev-wtabs">
        {tabs.map(([k, label, color, list]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            <b style={{ color }}>{list.length}</b><span>{label}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" className="ev-people">
        {shown.map((p) => (
          <span key={`${p.name}${p.me ? "-me" : ""}`} className={`ev-person${p.me ? " me" : ""}`}>
            <span className="ev-face" style={{ background: faceBg(p.name), width: 30, height: 30, fontSize: 11 }} aria-hidden="true">{initials(p.name)}</span>
            {p.me ? `${p.name} (you)` : p.name}
          </span>
        ))}
        {shown.length === 0 && <span className="ev-xs">{tab === "going" ? "Nobody yet." : tab === "notGoing" ? "Nobody's said no." : "Everyone has answered."}</span>}
      </div>
      {tab === "noAnswer" && live && shown.length > 0 && <span className="ev-xs">They haven&apos;t answered yet. The People team sees this list too, so they can follow up.</span>}
    </section>
  );

  const yes = e.answer === "yes";
  const ask = live && (
    <section className="ev-card" aria-labelledby="ev-ask">
      <b id="ev-ask" className="ev-cardtitle">Are you going?</b>
      <div role="group" aria-labelledby="ev-ask" className="ev-two">
        <button type="button" aria-pressed={yes} className={`ev-btn ev-btn-lg ${yes ? "ev-btn-on" : "ev-btn-out"}`} onClick={() => respond("yes")}>{yes && <Check size={18} aria-hidden="true" />}{yes ? "You're going" : "I'm going"}</button>
        <button type="button" aria-pressed={e.answer === "no"} className={`ev-btn ev-btn-lg ${e.answer === "no" ? "ev-btn-no" : "ev-btn-out"}`} onClick={() => respond("no")}>Not this time</button>
      </div>
      <span className="ev-xs">{e.answer ? "You can change it until it starts. " : "Helps the People team plan. "}Everyone can see your answer.</span>
    </section>
  );

  const also = live && sameDay.length > 0 && (
    <section className="ev-card" aria-labelledby="ev-also">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <b id="ev-also" className="ev-cardtitle">Also {day === today ? "today" : dayTitle(day, today).split(" · ")[0] === "Tomorrow" ? "tomorrow" : `on ${dayTitle(day, today).split(" · ")[0]}`}</b>
        <Link href="/feed/events" className="ev-link">All events ›</Link>
      </div>
      {sameDay.map((o) => {
        const clash = overlaps(e, o);
        return (
          <Link key={o.id} href={`/feed/events/${encodeURIComponent(o.id)}`} className="ev-also">
            <span className="ev-alsoband" style={{ background: catOf(o.category).color }} aria-hidden="true" />
            <span className="ev-infotext"><b>{o.title}</b><span className="ev-xs">{timeLabel(o.startsAt)} · {clash ? `overlaps this by ${overlapMinutes(e, o)} min` : o.location}</span></span>
            <span aria-hidden="true">›</span>
          </Link>
        );
      })}
    </section>
  );

  return (
    <div className="m3 m3-page ev-page ev-detail">
      {hero}
      {cancelled && <div role="status" className="ev-banner">This event was cancelled · {ist(e.cancelledAt!, { weekday: "short", day: "numeric", month: "short" }).replace(",", "")}</div>}
      <div className="ev-cols">
        <div className="ev-col">{details}{who}</div>
        <div className="ev-col">
          {ask}{also}
          {past && !cancelled && <section className="ev-card"><b className="ev-cardtitle">This event has passed</b><span className="ev-xs">Photos from it will show in the Feed if anyone posts them.</span></section>}
        </div>
      </div>
      {party > 0 && <Confetti key={party} />}
    </div>
  );
}

function Back({ inline }: { inline?: boolean }) {
  return <Link href="/feed/events" className={`m3-btn m3-btn-text ev-back${inline ? " ev-back-in" : ""}`} aria-label="Back to events"><ArrowLeft size={22} aria-hidden="true" /></Link>;
}

function Circle({ children }: { children: ReactNode }) {
  return <span aria-hidden="true" className="ev-circ">{children}</span>;
}

// A short burst when you say you're going; nothing for reduced motion (see m3.css).
function Confetti() {
  const cols = ["#E2605A", "#006493", "#2E7D4F", "#E7A33E", "#8E4EC6"];
  return (
    <div className="ev-confetti" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => (
        <span key={i} style={{ left: `${4 + ((i * 41) % 92)}%`, background: cols[i % 5], animationDuration: `${1.1 + (i % 4) * 0.2}s`, animationDelay: `${(i % 6) * 0.05}s` }} />
      ))}
    </div>
  );
}

