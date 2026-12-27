"use client";
import { useRef, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { DaysView } from "@/lib/days";
import { monthTitle, longDay } from "./format";

export type Day = DaysView["days"][number];

// What a tap on a date does (boards DaysPhone / DaysDesktop): a future working day is planned or
// skipped straight away; past days, today, leave and closed days open the day panel; weekends
// and holidays do nothing.
export type Tap = "plan" | "open" | null;
export function tapFor(view: DaysView, day: Day): Tap {
  if (day.date > view.today && day.working && !day.closed && !day.leave) return "plan";
  if (!day.working && !day.closed && !day.leave && !day.mode) return null;
  return "open";
}

export const isMissing = (view: DaysView, day: Day) => day.date < view.today && day.working && !day.closed && !day.leave && !day.mode;

type Look = { tone: string; label: string };
function look(view: DaysView, day: Day): Look {
  const today = day.date === view.today;
  if (day.mode === "office") return { tone: "office", label: today ? "Office · today" : "Office" };
  if (day.mode === "remote") return { tone: "remote", label: "Remote" };
  if (day.leave === "approved") return { tone: "leave", label: "Leave" };
  if (day.leave === "pending") return { tone: "leave-pending", label: "Leave · pending" };
  if (day.closed) return { tone: "closed", label: day.closed };
  if (day.planned) return { tone: "planned", label: day.added ? "Planned" : "Usual day" };
  if (isMissing(view, day)) return { tone: "missing", label: "Not marked" };
  if (today) return { tone: "today", label: "Mark today" };
  if (!day.working) return { tone: "off", label: day.off ?? "" };
  return { tone: day.date > view.today ? "future" : "plain", label: "" };
}

const stateWords = (view: DaysView, day: Day) => {
  if (day.mode) return day.mode === "office" ? "office" : "remote";
  if (day.leave) return day.leave === "approved" ? "leave" : "leave pending";
  if (day.closed) return `office closed, ${day.closed}`;
  if (day.planned) return "planned, tap to skip";
  if (isMissing(view, day)) return "nothing marked";
  if (day.date > view.today && day.working) return "tap to plan";
  return day.off ?? "";
};

const LEGEND: [string, string][] = [["Office", "office"], ["Remote", "remote"], ["Planned", "planned"], ["Leave", "leave"], ["Not marked", "missing"], ["Fix asked", "fix"]];
const HEADS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function Calendar({ view, selected, canPrev, canNext, onMonth, onToday, onTap }: {
  view: DaysView; selected: string | null; canPrev: boolean; canNext: boolean;
  onMonth: (by: number) => void; onToday: () => void; onTap: (day: Day) => void;
}) {
  const { month, today } = view;
  const offset = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const current = month === today.slice(0, 7);
  const past = month < today.slice(0, 7);
  // Swipe left or right on the grid (phones) changes the month.
  const start = useRef<{ x: number; y: number } | null>(null);
  const down = (e: PointerEvent) => { if (e.pointerType !== "mouse") start.current = { x: e.clientX, y: e.clientY }; };
  const up = (e: PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && canNext) onMonth(1);
      if (dx > 0 && canPrev) onMonth(-1);
    }
  };
  const legend = [...LEGEND, ...(view.days.some((d) => d.closed) ? [["Closed", "closed"] as [string, string]] : [])];

  return (
    <section aria-labelledby="dy-month" className="m3-card dy-cal">
      <div className="dy-cal-head">
        <button type="button" className="dy-mnav dy-phone-only" aria-label="Previous month" disabled={!canPrev} onClick={() => onMonth(-1)}><ChevronLeft size={22} aria-hidden="true" /></button>
        <h2 id="dy-month">{monthTitle(month)}</h2>
        {!current && <button type="button" className="m3-btn m3-btn-outlined dy-today-btn" onClick={onToday}>Today</button>}
        <button type="button" className="dy-mnav dy-wide-only" aria-label="Previous month" title="Previous month (←)" disabled={!canPrev} onClick={() => onMonth(-1)}><ChevronLeft size={22} aria-hidden="true" /></button>
        <button type="button" className="dy-mnav" aria-label="Next month" title="Next month (→)" disabled={!canNext} onClick={() => onMonth(1)}><ChevronRight size={22} aria-hidden="true" /></button>
      </div>
      <div className="dy-grid" role="group" aria-label={`Your days in ${monthTitle(month)}`} onPointerDown={down} onPointerUp={up} onPointerCancel={() => { start.current = null; }}>
        {HEADS.map((h, i) => <span key={h} aria-hidden="true" className="dy-head" data-weekend={i > 4 || undefined}><span className="dy-wide-only">{h}</span><span className="dy-phone-only">{h[0]}</span></span>)}
        {Array.from({ length: offset }, (_, i) => <span key={`pad-${i}`} aria-hidden="true" />)}
        {view.days.map((day) => {
          const l = look(view, day);
          const tap = tapFor(view, day);
          const isToday = day.date === today;
          const fixAsked = day.fix?.status === "pending";
          const hover = tap === "plan" ? (day.planned ? "Skip" : "+ Plan") : "";
          const aria = `${longDay(day.date)}${isToday ? ", today" : ""}${stateWords(view, day) ? `, ${stateWords(view, day)}` : ""}${fixAsked ? ", fix asked" : ""}`;
          return (
            <span key={day.date} className="dy-slot">
              <button type="button" className="dy-cell" data-tone={l.tone} data-today={isToday || undefined} data-hover={hover ? "" : undefined}
                aria-label={aria} aria-pressed={tap === "open" ? selected === day.date : tap === "plan" ? day.planned : undefined}
                data-selected={selected === day.date || undefined} disabled={!tap} onClick={() => tap && onTap(day)}>
                <span className="dy-n">{Number(day.date.slice(8))}</span>
                <span className="dy-lb" aria-hidden="true">{l.label}</span>
                {hover && <span className="dy-hv" aria-hidden="true">{hover}</span>}
                {fixAsked && <span className="dy-dot" aria-hidden="true" title="Fix asked" />}
              </button>
            </span>
          );
        })}
      </div>
      <div className="dy-legend" aria-hidden="true">
        {legend.map(([name, tone]) => <span key={name}><i data-tone={tone} />{name}</span>)}
      </div>
      <span className="m3-small dy-hint">
        {past ? "Tap a day to see how it counted or ask for a fix." : current ? "Tap a future date to plan it, a past one to see how it counted." : "Tap a date to plan it."}
        <span className="dy-wide-only"> <kbd>←</kbd> <kbd>→</kbd> change month.</span>
      </span>
    </section>
  );
}
