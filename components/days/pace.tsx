import type { DaysView } from "@/lib/days";
import { monthPresence, plannedCount } from "@/lib/pace";
import { monthName } from "./format";

// The month's pace, then how many of its working days you were present (boards DaysPhone / DaysDesktop): done, planned, and how many are needed.
export function monthPace(view: DaysView) {
  const done = view.summary.done;
  const planned = plannedCount(view);
  const target = view.summary.target;
  const past = view.month < view.today.slice(0, 7);
  const reach = done + planned;
  if (!target) return { done, planned, target, past, title: `${monthName(view.month)}: ${done} office days`, verdict: "No office days needed", good: true };
  const title = past ? `${monthName(view.month)}: ${done} office days` : `${monthName(view.month)}: ${done} done, ${planned} planned`;
  const verdict = past ? (done >= target ? `Reached ${target}` : `Short by ${target - done}`) : reach >= target ? "On track" : `Plan ${target - reach} more`;
  return { done, planned, target, past, title, verdict, good: past ? done >= target : reach >= target };
}

export function PaceCard({ view }: { view: DaysView }) {
  const p = monthPace(view);
  const reach = p.past ? p.done : p.done + p.planned;
  const slots = p.target ? Math.max(p.target, Math.min(12, reach)) : 0;
  return (
    <section className="m3-card dy-pace" aria-label={`${p.title}. ${p.verdict}`}>
      <div className="dy-pace-top">
        <b>{p.title}</b>
        <span className={p.good ? "dy-good" : "dy-warn"}>{p.verdict}</span>
      </div>
      {slots > 0 && (
        <>
          <div className="dy-slots" aria-hidden="true">
            {Array.from({ length: slots }, (_, i) => <span key={i} data-s={i < p.done ? "done" : i < reach ? "planned" : "needed"} />)}
          </div>
          <div className="dy-pace-legend" aria-hidden="true">
            <span><i data-s="done" />Done {p.done}</span>
            {!p.past && <span><i data-s="planned" />Planned {p.planned}</span>}
            <span><i data-s="needed" />Needed {p.target}</span>
          </div>
        </>
      )}
      <Presence view={view} />
    </section>
  );
}

function Presence({ view }: { view: DaysView }) {
  const n = monthPresence(view);
  if (!n.total) return null;
  const parts = [[n.office, "office"], [n.remote, "remote"], [n.leave, "on leave"]].filter(([k]) => k).map(([k, what]) => `${k} ${what}`);
  return (
    <div className="dy-present">
      <div className="dy-pace-top">
        <b>{n.started ? `Present ${n.present} of ${n.total} working days` : `${n.total} working days`}</b>
        {n.missing > 0 && <span className="dy-missing">{n.missing} not marked</span>}
      </div>
      {parts.length > 0 && <span className="m3-small">{parts.join(" · ")}</span>}
    </div>
  );
}
