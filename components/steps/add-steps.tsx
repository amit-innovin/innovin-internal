"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { celebrate } from "@/components/m3/celebrate";
import { useInstantAction } from "@/lib/actions";
import type { Steps } from "@/lib/queries";
import { GOAL, fmt, weekday } from "./ring";

// One add, or its Undo (which sets the day's total back without that add).
export type StepsWrite = { date: string; today: string; add?: number; set?: number; prev: number; passed?: string };

const stepsOn = (data: Steps, date: string) => {
  const r = data.me?.recent.find((x) => x.date === date);
  return r ? (r.steps ?? (r.hit ? GOAL : 0)) : 0;
};

// Who you pass this week with `add` more steps: the highest-placed person now ahead of you.
function passes(data: Steps, date: string, add: number): string | undefined {
  const week = data.league?.week;
  if (!data.inLeague || !week || date < data.league!.weekFrom) return undefined;
  const me = week.find((r) => r.me);
  const mine = me?.steps ?? 0;
  const passed = week.filter((r) => !r.me && r.steps >= mine && r.steps < mine + add);
  return passed[0]?.name.split(/\s+/)[0];
}

export function useAddSteps() {
  const qc = useQueryClient();
  return useInstantAction<StepsWrite, Steps>({
    feature: "steps",
    queryKey: ["steps"],
    request: (v) => ({ url: "/api/steps", method: "POST", json: v.add !== undefined ? { add: v.add, date: v.date } : { steps: v.set, date: v.date } }),
    apply: (d, v) => {
      if (!d?.me) return d;
      const total = v.add !== undefined ? stepsOn(d, v.date) + v.add : (v.set ?? 0);
      const row = { date: v.date, hit: total >= GOAL, steps: total };
      const recent = d.me.recent.some((r) => r.date === v.date) ? d.me.recent.map((r) => (r.date === v.date ? row : r)) : [...d.me.recent, row];
      return { ...d, me: { ...d.me, recent, today: v.date === v.today ? { hit: row.hit, steps: total } : d.me.today } };
    },
    // Undo takes back only this add from the day's total now, so a later add survives it.
    reverse: (v) => {
      if (v.add === undefined) return null;
      const d = qc.getQueryData<Steps>(["steps"]);
      const now = d ? stepsOn(d, v.date) : v.prev + v.add;
      return { date: v.date, today: v.today, set: Math.max(0, now - v.add), prev: now };
    },
    message: (v) => `Added ${fmt(v.add ?? 0)}${v.date === v.today ? "" : ` to ${weekday(v.date)}`}${v.passed ? ` · you passed ${v.passed}!` : ""}`,
  });
}

export function AddSteps({ data, date, label, onAdd }: { data: Steps; date: string; label: string; onAdd: (v: StepsWrite) => void }) {
  const [value, setValue] = useState("");
  const add = (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > 50_000) return;
    const prev = stepsOn(data, date);
    const passed = passes(data, date, n);
    onAdd({ date, today: data.today, add: n, prev, passed });
    if ((date === data.today && prev < GOAL && prev + n >= GOAL) || passed) celebrate();
    setValue("");
  };
  return (
    <section aria-labelledby="st-add" className="st-card">
      <h2 id="st-add" className="st-h2">Add steps for {label}</h2>
      <div className="st-quick">
        {[500, 1000, 2500].map((n) => <button key={n} type="button" className="st-quickbtn" onClick={() => add(n)}>+{fmt(n)}</button>)}
      </div>
      <form className="st-addrow" onSubmit={(e) => { e.preventDefault(); add(Number(value)); }}>
        <input aria-label="Steps to add" inputMode="numeric" placeholder="Or type from your phone's counter" value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, "").slice(0, 5))} className="st-input" />
        <button type="submit" className="st-addbtn" disabled={!value}>Add</button>
      </form>
    </section>
  );
}

