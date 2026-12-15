"use client";
import { useEffect } from "react";
import { GOAL, fmt, weekday } from "./ring";

const short = (n: number) => (n === 0 ? "–" : n < 1000 ? String(n) : `${(n / 1000).toFixed(n % 1000 < 50 || n >= 100_000 ? 0 : 1)}k`);
// Height of the count + weekday under each bar; the 10K line is measured from above it.
const LABELS = 40;

// The last 7 days; each bar is a button that picks its day for the ring and the add card.
export function WeekChart({ days, today, selected, onSelect }: {
  days: { date: string; steps: number }[]; today: string; selected: string; onSelect: (date: string) => void;
}) {
  const top = Math.max(GOAL, ...days.map((d) => d.steps)) * 1.08;
  const at = days.findIndex((d) => d.date === selected);

  // ← → step through the days on a keyboard, unless you're typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const next = days[at + (e.key === "ArrowLeft" ? -1 : 1)];
      if (next) { e.preventDefault(); onSelect(next.date); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [days, at, onSelect]);

  return (
    <section aria-labelledby="st-week" className="st-card st-weekcard">
      <div className="st-weekhead">
        <h2 id="st-week" className="st-h2">Last 7 days</h2>
        <span className="st-hint"><span className="st-phone">Tap</span><span className="st-desk">Click</span> a day to see or add to it</span>
      </div>
      <div className="st-chart" role="group" aria-label="Last 7 days">
        <span aria-hidden="true" className="st-goal" style={{ bottom: `calc(${LABELS}px + (100% - ${LABELS}px) * ${GOAL / top})` }}><span>10K</span></span>
        {days.map((d) => {
          const on = d.date === selected;
          const hit = d.steps >= GOAL;
          const day = d.date === today ? "Today" : weekday(d.date);
          return (
            <button key={d.date} type="button" className="st-bar" aria-pressed={on} onClick={() => onSelect(d.date)} aria-label={`${day}, ${fmt(d.steps)} steps`}>
              <span className="st-bartrack" aria-hidden="true">
                <span className="st-barfill" style={{ height: `${Math.max(2, (100 * d.steps) / top)}%`, background: hit ? "#2E7D4F" : on ? "#4FA36F" : "#B9DCC5", outline: on ? "2px solid #181C20" : undefined }} />
              </span>
              <span className="st-barlab" aria-hidden="true">
                <b style={{ color: hit ? "#2E7D4F" : "#181C20" }}>{short(d.steps)}</b>
                <span style={on ? { fontWeight: 800, color: "#181C20" } : undefined}>{day}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="st-hint st-desk st-keys"><kbd>←</kbd> <kbd>→</kbd> move between days</p>
    </section>
  );
}
