"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useHeldSend } from "@/lib/actions";
import { readError, send } from "@/lib/fetcher";
import type { Steps } from "@/lib/queries";
import { fmt } from "./ring";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

function useLeague() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (on: boolean) => {
      const res = await send("/api/steps/league", { method: "POST", json: { on } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["steps"] }),
    onError: (e) => toast.error(e.message),
  });
}

export function League({ data }: { data: Steps }) {
  const [period, setPeriod] = useState<"week" | "today">("week");
  const league = useLeague();
  const nudge = useHeldSend<{ email: string; name: string }, Steps>({
    feature: "steps",
    key: (v) => `nudge:${v.email}`,
    request: (v) => ({ url: "/api/steps/nudge", method: "POST", json: { email: v.email } }),
    message: (v) => `Nudging ${v.name}…`,
    queryKey: ["steps"],
    apply: (d, v) => (d ? { ...d, nudged: [...d.nudged, v.email] } : d),
  });

  if (!data.inLeague || !data.league) return (
    <section aria-labelledby="st-league" className="st-card">
      <h2 id="st-league" className="st-h2">Step league</h2>
      <p className="st-muted">Compare your week with others who join, and nudge each other. Leave any time.</p>
      <button type="button" className="m3-btn m3-btn-tonal" style={{ alignSelf: "flex-start" }} disabled={league.isPending} onClick={() => league.mutate(true)}>Join the league</button>
    </section>
  );

  const table = period === "week" ? data.league.week : data.league.today;
  const gap = data.league.nudge[period];
  const top = Math.max(1, ...table.map((r) => r.steps));
  return (
    <section aria-labelledby="st-league" className="st-card">
      <div className="st-leaguehead">
        <h2 id="st-league" className="st-h2">Step league</h2>
        <div role="group" aria-label="Period" className="st-seg">
          {(["week", "today"] as const).map((p) => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>{p === "week" ? "This week" : "Today"}</button>)}
        </div>
      </div>
      <p className="st-gap" style={!gap && table[0]?.me ? { color: "#2E7D4F" } : undefined}>
        {gap ? `${fmt(gap.steps)} ${gap.steps === 1 ? "step" : "steps"} to pass ${gap.name} ${period === "week" ? "this week" : "today"}` : table[0]?.me ? "You're leading. Enjoy the view." : table.length ? "" : "Nobody in the league has logged steps yet."}
      </p>
      <ol className="st-rows">
        {table.map((r, i) => {
          const nudged = data.nudged.includes(r.email);
          return (
            <li key={r.email} className={r.me ? "st-row st-me" : "st-row"}>
              <span className="st-rank" style={i === 0 ? { color: "#B8860B" } : undefined}>{i + 1}</span>
              <span className="st-init" aria-hidden="true">{initials(r.name)}</span>
              <span className="st-rowmain">
                <span className="st-rowtop"><span style={{ fontWeight: r.me ? 700 : 500 }}>{r.me ? `${r.name} (you)` : r.name}</span><span className="st-rowsteps">{fmt(r.steps)}</span></span>
                <span className="st-track" aria-hidden="true"><span style={{ width: `${(100 * r.steps) / top}%`, background: r.me ? "#2E7D4F" : "#9CCAE8" }} /></span>
              </span>
              {!r.me && (
                <button type="button" aria-pressed={nudged} aria-label={nudged ? `Nudged ${r.name}` : `Nudge ${r.name}`} disabled={nudged}
                  onClick={() => nudge({ email: r.email, name: r.name })}
                  className={`m3-btn ${nudged ? "m3-btn-tonal" : "m3-btn-outlined"} st-nudge`}>{nudged ? "Nudged" : "Nudge"}</button>
              )}
            </li>
          );
        })}
      </ol>
      <p className="st-muted">A nudge sends one friendly &ldquo;time for a walk?&rdquo;, only to people in the league, once a day each.</p>
      <button type="button" className="st-link" disabled={league.isPending} onClick={() => league.mutate(false)}>Leave the league</button>
    </section>
  );
}
