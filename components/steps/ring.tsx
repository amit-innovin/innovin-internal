"use client";
// The day's ring: fills toward 10K and turns dark green at the goal, with a rolling count.

import type { Steps } from "@/lib/queries";

export const GOAL = 10_000;
// Your place in this week's league table (by steps, as the table shows it); null outside the league.
export const leagueRank = (d: Steps) => {
  const i = d.inLeague ? (d.league?.week.findIndex((r) => r.me) ?? -1) : -1;
  return i >= 0 ? i + 1 : null;
};
export const fmt = (n: number) => n.toLocaleString("en-IN");
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
export const weekday = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(utc(date));
export const addDays = (date: string, n: number) => new Date(utc(date).getTime() + n * 86_400_000).toISOString().slice(0, 10);
// "Today", "Mon, yesterday" or "Thu".
export const dayName = (date: string, today: string) =>
  date === today ? "Today" : date === addDays(today, -1) ? `${weekday(date)}, yesterday` : weekday(date);

// Each digit rolls to its value; screen readers get the plain number from the parent's label.
export function Rolling({ value }: { value: string }) {
  return (
    <span className="st-roll" aria-hidden="true">
      {[...value].map((c, i) => /\d/.test(c)
        ? <span key={value.length - i} className="st-digit"><span style={{ transform: `translateY(-${Number(c)}em)` }}>{"0123456789".split("").map((d) => <span key={d}>{d}</span>)}</span></span>
        : <span key={`s${value.length - i}`}>{c}</span>)}
    </span>
  );
}

export function StepsRing({ steps, label }: { steps: number; label: string }) {
  const pct = Math.min(100, (100 * steps) / GOAL);
  const hit = steps >= GOAL;
  const fill = hit ? "#2E7D4F" : "#4FA36F";
  return (
    <div className="st-ring" style={{ background: `conic-gradient(${fill} ${pct}%, #E3EFE6 0)` }}
      role="img" aria-label={`${label}: ${fmt(steps)} steps${hit ? ", goal reached" : `, ${fmt(GOAL - steps)} to 10K`}`}>
      <div className="st-ring-in">
            <span className="st-ring-day">{label}</span>
            <span className="st-ring-num"><Rolling value={fmt(steps)} /></span>
            <span className="st-ring-left" style={hit ? { color: "#2E7D4F", fontWeight: 700 } : undefined}>{hit ? "Goal reached" : `${fmt(GOAL - steps)} to 10K`}</span>
      </div>
    </div>
  );
}
