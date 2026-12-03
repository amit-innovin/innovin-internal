"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { DaysView } from "@/lib/days";
import { plannedCount } from "@/lib/pace";
import { useSetOfficeDays } from "@/lib/queries";
import { monthName } from "./format";

const DAYS = [["Mon", "Monday"], ["Tue", "Tuesday"], ["Wed", "Wednesday"], ["Thu", "Thursday"], ["Fri", "Friday"]] as const;

// The weekdays you usually come in (Monday = 0). Each tap saves; single dates change on the calendar.
// The month's count under the usual days: how many office days you need, how many you've
// done, and how many are planned (your usual days plus dates you added), so a change to your
// usual days shows straight away whether the month adds up.
function MonthCount({ view }: { view: DaysView }) {
  const items: [string, number][] = [
    ...(view.summary.target ? [["Needed", view.summary.target] as [string, number]] : []),
    ["Done", view.summary.done],
    ["Planned", plannedCount(view)],
  ];
  return (
    <div role="group" aria-label={`${monthName(view.month)} office days`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>{monthName(view.month)}</span>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: 8 }}>
        {items.map(([label, n]) => (
          <span key={label} aria-label={`${label}: ${n}`} style={{ display: "flex", flexDirection: "column", padding: "8px 12px", borderRadius: 12, background: "#F6F8FC" }}>
            <b aria-hidden="true" style={{ fontSize: 22, lineHeight: "28px", fontVariantNumeric: "tabular-nums" }}>{n}</b>
            <span aria-hidden="true" className="m3-small">{label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function UsualDays({ officeDays, view }: { officeDays: number[]; view: DaysView }) {
  const save = useSetOfficeDays();
  const [picked, setPicked] = useState(officeDays);
  useEffect(() => { if (!save.isPending) setPicked(officeDays); }, [officeDays, save.isPending]);
  const toggle = (i: number) => {
    const next = picked.includes(i) ? picked.filter((d) => d !== i) : [...picked, i].sort((a, b) => a - b);
    const before = picked;
    setPicked(next);
    save.mutate(next, { onError: (e) => { setPicked(before); toast.error(e.message); } });
  };
  return (
    <section aria-labelledby="days-usual" className="td-sec">
      <div className="td-sech"><h2 id="days-usual">Your usual office days</h2></div>
      <div className="td-card">
        <div role="group" aria-labelledby="days-usual" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {DAYS.map(([short, full], i) => {
            const on = picked.includes(i);
            return (
              <button key={short} type="button" aria-pressed={on} aria-label={full} disabled={save.isPending} onClick={() => toggle(i)}
                style={{ height: 40, minWidth: 52, padding: "0 12px", borderRadius: 8, fontSize: 14, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", border: on ? "1px solid var(--m3-secondary-container)" : "1px solid var(--m3-outline)", background: on ? "var(--m3-secondary-container)" : "transparent", color: on ? "var(--m3-on-secondary-container)" : "var(--m3-on-surface-variant)" }}>{short}</button>
            );
          })}
        </div>
        <MonthCount view={view} />
      </div>
    </section>
  );
}
