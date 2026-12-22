"use client";
// Events (canvas: EventsPhone / EventsDesktop). Upcoming or Past, filtered by category or "I'm
// going", grouped by day. Phones get a week strip that jumps to a day; from 1100px a week calendar
// sits beside the agenda (this week and the next three). Answering is instant, with Undo, and warns
// when an event overlaps another you're going to. Tab and filter live in the URL.
import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Avatar, QueryState } from "@/components/m3";
import { WorkspaceLink as Link, useWorkspaceReplace } from "@/components/m3/workspace-link";
import { byDay, clashWith, daysFrom, eventEnd, istDay, lengthLabel, overlaps, weekStart } from "@/lib/event-rules";
import { eventListKey, useEventList, type EventView } from "@/lib/queries";
import { todayIST } from "@/lib/time";
import { useAnswer } from "./actions";
import { CATEGORY, catOf, dayTitle, faceBg, timeLabel } from "./event-ui";

type When = "upcoming" | "past";
const FILTERS = ["all", "mine", ...Object.keys(CATEGORY)] as const;
type Filter = (typeof FILTERS)[number];
const WEEKS = 4;

export function EventsPage() {
  const params = useSearchParams();
  const pathname = usePathname();
  const replace = useWorkspaceReplace();
  const when: When = params.get("when") === "past" ? "past" : "upcoming";
  const filter: Filter = (FILTERS as readonly string[]).includes(params.get("show") ?? "") ? (params.get("show") as Filter) : "all";
  const setParams = (next: { when?: When; show?: Filter }) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) if (v === undefined || v === "all" || v === "upcoming") q.delete(k); else q.set(k, v);
    replace(`${pathname}${q.size ? `?${q}` : ""}`, { scroll: false });
  };
  const query = useEventList(when);
  const answer = useAnswer(eventListKey(when));
  const today = todayIST();
  const all = useMemo(() => query.data ?? [], [query.data]);
  const goingTo = all.filter((e) => e.answer === "yes" && !e.cancelledAt);
  const shown = all.filter((e) => filter === "all" || (filter === "mine" ? e.answer === "yes" : e.category === filter));
  const groups = byDay(shown, when === "past" ? "desc" : "asc");

  const respond = (e: EventView) => {
    const to = e.answer === "yes" ? null : "yes";
    const clash = to === "yes" ? clashWith({ ...e, cancelled: false }, goingTo.map((g) => ({ ...g, cancelled: !!g.cancelledAt })))?.title : undefined;
    answer({ id: e.id, title: e.title, to, from: e.answer, me: e.me, clash });
  };
  const jump = (day: string) => document.getElementById(`ev-day-${day}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="m3 m3-page ev-page">
      <header className="ev-head">
        <span className="ev-titles"><Link href="/feed" className="ev-kicker">Team updates</Link><h1 className="ev-h1">Events</h1></span>
        <div role="tablist" aria-label="Upcoming or past" className="ev-seg">
          {([["upcoming", "Upcoming"], ["past", "Past"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={when === k} className={when === k ? "on" : ""} onClick={() => setParams({ when: k, show: "all" })}>{l}</button>
          ))}
        </div>
      </header>

      {when === "upcoming" && <WeekStrip events={all} today={today} onPick={jump} />}

      <div role="group" aria-label="Show" className="ev-chips">
        {FILTERS.filter((k) => when === "upcoming" || k !== "mine").map((k) => (
          <button key={k} type="button" aria-pressed={filter === k} className={`ev-chip${filter === k ? " on" : ""}`} onClick={() => setParams({ show: k })}>
            {k !== "all" && k !== "mine" && <span className="ev-cdot" style={{ background: catOf(k).color }} aria-hidden="true" />}
            {k === "all" ? "All" : k === "mine" ? "I'm going" : catOf(k).label}
          </button>
        ))}
      </div>

      {!query.data ? <QueryState error={query.error} onRetry={() => query.refetch()} what="events" /> : (
        <div className={`ev-grid${when === "upcoming" ? " ev-with-cal" : ""}`}>
          <div className="ev-agenda">
            {groups.map((g) => {
              const mine = g.items.filter((e) => e.answer === "yes" && !e.cancelledAt).length;
              return (
                <section key={g.day} id={`ev-day-${g.day}`} aria-label={dayTitle(g.day, today)} className="ev-day">
                  <div className="ev-dayhead"><b>{dayTitle(g.day, today).toUpperCase()}</b><span className="ev-xs">{g.items.length} {g.items.length === 1 ? "event" : "events"}{mine ? ` · you're going to ${mine}` : ""}</span></div>
                  {g.items.map((e) => <Row key={e.id} e={e} past={when === "past"} goingTo={goingTo} onAnswer={() => respond(e)} />)}
                </section>
              );
            })}
            {groups.length === 0 && <div className="ev-card ev-empty">{filter === "mine" ? "You haven't said yes to anything yet." : "Nothing here."}</div>}
          </div>
          {when === "upcoming" && <WeekCalendar events={all} today={today} onPick={jump} />}
        </div>
      )}
    </div>
  );
}

function Row({ e, past, goingTo, onAnswer }: { e: EventView; past: boolean; goingTo: EventView[]; onAnswer: () => void }) {
  const cat = catOf(e.category);
  const cancelled = !!e.cancelledAt;
  const clash = e.answer === "yes" ? clashWith({ ...e, cancelled }, goingTo.map((g) => ({ ...g, cancelled: !!g.cancelledAt }))) : null;
  const going = e.answer === "yes";
  const more = Math.max(0, e.going - e.faces.length);
  return (
    <article className="ev-card ev-row" style={{ opacity: cancelled || past ? 0.62 : 1 }}>
      <span className="ev-band" style={{ background: cancelled ? "#C1C7CE" : cat.color }} aria-hidden="true" />
      <div className="ev-rowbody">
        <Link href={`/feed/events/${encodeURIComponent(e.id)}`} className="ev-rowlink">
          <span className="ev-when"><b>{timeLabel(e.startsAt)}</b><span className="ev-xs">{lengthLabel(e)}</span></span>
          <span className="ev-what">
            <b style={{ textDecoration: cancelled ? "line-through" : "none" }}>{e.title}</b>
            <span className="ev-xs">{cat.label}{e.location ? ` · ${e.location}` : ""}</span>
          </span>
          <ChevronRight size={18} aria-hidden="true" className="ev-go" />
        </Link>
        {clash && <span role="note" className="ev-clash">⚠ Overlaps {clash.title}, which you&apos;re also going to</span>}
        {cancelled && <span className="ev-cancelled">Cancelled</span>}
        {past && !cancelled && e.going > 0 && <span className="ev-xs" style={{ paddingLeft: 76, fontWeight: 700 }}>{e.going} went</span>}
        {!cancelled && !past && (
          <div className="ev-answerrow">
            <span className="ev-faces" aria-label={e.going ? `${e.going} going` : "Nobody's said yes yet"}>
              {e.faces.map((f, i) => <Avatar key={`${f.name}-${i}`} name={f.name} pic={f.pic} size={26} className="ev-face" style={{ background: faceBg(f.name), marginLeft: i ? -6 : 0 }} />)}
              {more > 0 && <span className="ev-xs" style={{ marginLeft: 6, fontWeight: 700 }}>+{more}</span>}
              {e.going === 0 && <span className="ev-xs">Be the first</span>}
            </span>
            <button type="button" aria-pressed={going} aria-label={going ? `Going to ${e.title}` : `I'm in for ${e.title}`} className={`ev-btn ${going ? "ev-btn-on" : "ev-btn-out"}`} onClick={onAnswer}>{going ? "✓ Going" : "I'm in"}</button>
          </div>
        )}
      </div>
    </article>
  );
}

// Phones: this week from today, with a dot per event (in its category's colour). Tap to jump.
function WeekStrip({ events, today, onPick }: { events: EventView[]; today: string; onPick: (day: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div className="ev-strip ev-phone-only" role="group" aria-label="This week">
      {daysFrom(today, 7).map((d) => {
        const evs = events.filter((e) => istDay(e.startsAt) === d && !e.cancelledAt);
        const on = picked === d;
        return (
          <button key={d} type="button" aria-label={`${dayTitle(d, today, true)}, ${evs.length} ${evs.length === 1 ? "event" : "events"}`} aria-pressed={on}
            className={`ev-sday${on ? " on" : d === today ? " today" : ""}`} onClick={() => { setPicked(d); if (evs.length) onPick(d); }}>
            <span className="ev-swd">{d === today ? "Today" : new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(new Date(`${d}T00:00:00Z`))}</span>
            <b>{Number(d.slice(8))}</b>
            <span className="ev-dots">{evs.slice(0, 3).map((e) => <span key={e.id} style={{ background: on ? "#fff" : catOf(e.category).color }} />)}</span>
          </button>
        );
      })}
    </div>
  );
}

const H0 = 7, H1 = 20, PX = 30;

// From 1100px: a week of time blocks, this week and the next three. Blocks that overlap share the
// column; your events are filled, the rest outlined; an overlap you're going to is ringed.
function WeekCalendar({ events, today, onPick }: { events: EventView[]; today: string; onPick: (day: string) => void }) {
  const first = weekStart(today);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const days = daysFrom(first, WEEKS * 7).slice(offset * 7, offset * 7 + 7);
  const mins = (iso: string) => { const d = new Date(Date.parse(iso) + 5.5 * 3_600_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const y = (m: number) => Math.max(0, Math.min((H1 - H0) * PX, ((m - H0 * 60) / 60) * PX));
  const going = events.filter((e) => e.answer === "yes" && !e.cancelledAt);
  const short = (day: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${day}T00:00:00Z`));
  const label = `${["This week", "Next week", "In 2 weeks", "In 3 weeks"][offset] ?? `In ${offset} weeks`} · ${short(days[0]!)} – ${short(days[6]!)}`;
  return (
    <aside className="ev-card ev-cal ev-wide-only" aria-label="Week calendar">
      <div className="ev-calhead">
        <b>{label}</b>
        <button type="button" className="ev-btn ev-btn-soft ev-sq" aria-label="Previous week" disabled={offset === 0} onClick={() => setOffset(offset - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
        <button type="button" className="ev-btn ev-btn-soft" onClick={() => setOffset(0)}>This week</button>
        <button type="button" className="ev-btn ev-btn-soft ev-sq" aria-label="Next week" disabled={offset === WEEKS - 1} onClick={() => setOffset(offset + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
      </div>
      <div className="ev-calcols">
        <span />
        {days.map((d) => (
          <button key={d} type="button" className={`ev-calday${d === today ? " today" : ""}`} onClick={() => onPick(d)} aria-label={dayTitle(d, today, true)}>
            <span>{new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(new Date(`${d}T00:00:00Z`))}</span><b>{Number(d.slice(8))}</b>
          </button>
        ))}
      </div>
      <div className="ev-calcols ev-calgrid" style={{ height: (H1 - H0) * PX }}>
        <div style={{ position: "relative" }}>
          {Array.from({ length: (H1 - H0) / 2 + 1 }, (_, i) => H0 + i * 2).map((h) => (
            <span key={h} className="ev-hour" style={{ top: (h - H0) * PX }}>{((h + 11) % 12) + 1}{h < 12 ? "a" : "p"}</span>
          ))}
        </div>
        {days.map((d) => {
          const evs = events.filter((e) => istDay(e.startsAt) === d).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
          return (
            <div key={d} className={`ev-calcol${d < today ? " past" : ""}`}>
              {evs.map((e) => {
                const lanes = evs.filter((o) => overlaps(e, o));
                const lane = lanes.indexOf(e);
                const mine = e.answer === "yes";
                const clash = mine && !!clashWith({ ...e, cancelled: !!e.cancelledAt }, going.map((g) => ({ ...g, cancelled: false })));
                const top = y(mins(e.startsAt)), h = Math.max(14, y(mins(eventEnd(e))) - top);
                return (
                  <Link key={e.id} href={`/feed/events/${encodeURIComponent(e.id)}`} className="ev-blk" title={`${e.title} · ${timeLabel(e.startsAt)}`}
                    style={{ top, height: h, left: `${(lane / lanes.length) * 100}%`, width: `calc(${100 / lanes.length}% - 2px)`,
                      background: mine ? "#006493" : "#EAF4FB", color: mine ? "#fff" : "#0C1D29", border: mine ? "0" : "1px solid #006493",
                      opacity: e.cancelledAt ? 0.45 : 1, textDecoration: e.cancelledAt ? "line-through" : "none", boxShadow: clash ? "0 0 0 2px #E7A33E" : "none" }}>
                    {e.title}
                  </Link>
                );
              })}
              {d === today && mins(new Date(now).toISOString()) >= H0 * 60 && mins(new Date(now).toISOString()) <= H1 * 60 && (
                <span className="ev-now" style={{ top: y(mins(new Date(now).toISOString())) }} aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
      <div className="ev-legend">
        <span><i style={{ background: "#006493" }} />You&apos;re going</span>
        <span><i style={{ background: "#EAF4FB", border: "1px solid #006493" }} />Not answered</span>
        <span><i style={{ border: "2px solid #E7A33E" }} />Overlap</span>
      </div>
    </aside>
  );
}
