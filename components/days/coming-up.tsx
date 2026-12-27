import type { DaysView } from "@/lib/days";
import { comingUp } from "@/lib/plan";
import { dayNumber, weekdayShort } from "./format";

const monthShort = (date: string) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

// Your next planned days, this month and next. Only yours: no faces or names (owner ruling).
export function ComingUp({ views, today }: { views: DaysView[]; today: string }) {
  const days = views.flatMap((v) => comingUp(v, 6)).filter((d, i, all) => all.findIndex((x) => x.date === d.date) === i).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  return (
    <section aria-labelledby="dy-coming" className="td-sec">
      <div className="td-sech"><h2 id="dy-coming">Coming up</h2><span className="m3-small">Only you see this</span></div>
      {days.length === 0 ? (
        <div className="m3-card"><p className="m3-small" style={{ margin: 0 }}>Nothing planned yet. Tap a date above.</p></div>
      ) : (
        <ul className="dy-coming">
          {days.map((d) => (
            <li key={d.date}>
              <span className="m3-small" style={{ fontWeight: 700 }}>{weekdayShort(d.date)}{d.date.slice(0, 7) !== today.slice(0, 7) ? ` · ${monthShort(d.date)}` : ""}</span>
              <b>{dayNumber(d.date)}</b>
              <span className="m3-small">{d.usual ? "Usual day" : "Added by you"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
