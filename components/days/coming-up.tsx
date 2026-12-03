import type { DaysView } from "@/lib/days";
import { comingUp } from "@/lib/plan";
import { dayNumber, weekdayShort } from "./format";

// Your next planned days. Only yours: no faces or names (owner ruling: no groupism).
export function ComingUp({ view }: { view: DaysView }) {
  const days = comingUp(view);
  return (
    <section aria-labelledby="days-coming" className="td-sec">
      <div className="td-sech"><h2 id="days-coming">Coming up</h2></div>
      {days.length === 0 ? (
        <p className="m3-small" style={{ margin: "0 4px" }}>Nothing planned yet. Tap a date on the calendar to plan a day in.</p>
      ) : (
        <ul className="td-coming">
          {days.map((d) => (
            <li key={d.date} className="m3-card">
              <span className="m3-small" style={{ fontWeight: 600 }}>{weekdayShort(d.date)}</span>
              <span style={{ fontSize: 28, lineHeight: "32px", fontWeight: 600 }}>{dayNumber(d.date)}</span>
              <span className="m3-small">{d.usual ? "Your usual day" : "Added by you"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
