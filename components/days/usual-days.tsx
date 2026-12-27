"use client";
import type { DaysView } from "@/lib/days";

const DAYS = [["Mon", "Monday"], ["Tue", "Tuesday"], ["Wed", "Wednesday"], ["Thu", "Thursday"], ["Fri", "Friday"]] as const;

// The weekdays you usually come in (Monday = 0). Each tap saves at once with Undo (boards
// DaysPhone / DaysDesktop); single dates change on the calendar.
export function UsualDays({ view, onToggle }: { view: DaysView; onToggle: (next: number[]) => void }) {
  const picked = view.officeDays;
  const toggle = (i: number) => onToggle(picked.includes(i) ? picked.filter((d) => d !== i) : [...picked, i].sort((a, b) => a - b));
  return (
    <section aria-labelledby="dy-usual" className="td-sec">
      <div className="td-sech"><h2 id="dy-usual">Usual office days</h2></div>
      <div className="m3-card dy-usual">
        <div role="group" aria-labelledby="dy-usual" className="dy-usual-row">
          {DAYS.map(([short, full], i) => (
            <button key={short} type="button" aria-pressed={picked.includes(i)} aria-label={full} onClick={() => toggle(i)}>{short}</button>
          ))}
        </div>
        <span className="m3-small">Planned for you every week. Tap a date to skip just that one.</span>
      </div>
    </section>
  );
}
