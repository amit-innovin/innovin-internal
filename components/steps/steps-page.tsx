"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Avatar, Button, QueryState } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { Lappy } from "@/components/m3/lappy";
import { readError, send } from "@/lib/fetcher";
import { useSteps } from "@/lib/queries";
import { sevenDays } from "@/lib/steps-rules";

const GOAL = 10_000;
const fmt = (n: number) => n.toLocaleString("en-IN");
// "4.2k" under a chart bar: seven columns don't fit "10,000" on a phone.
const short = (n: number) => (n === 0 ? "–" : n < 1000 ? String(n) : `${(n / 1000).toFixed(n % 1000 < 50 || n >= 100_000 ? 0 : 1)}k`);
const weekday = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const dayLabel = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

function useStepsWrite<T>(url: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      const res = await send(url, { method: "POST", json: input });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["steps"] }),
  });
}

// 10K steps from the Material 3 prototype: your own count and week for everyone; the league
// (with "steps to pass" and once-a-day nudges) only among people who chose to join.
export function StepsPage() {
  const steps = useSteps();
  const add = useStepsWrite<{ add: number; date?: string }>("/api/steps");
  const league = useStepsWrite<{ on: boolean }>("/api/steps/league");
  const nudge = useStepsWrite<{ email: string }>("/api/steps/nudge");
  const [value, setValue] = useState("");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [period, setPeriod] = useState<"week" | "today">("week");
  const data = steps.data;
  if (!data?.me) return <div className="m3 m3-page m3-today m3-stack"><PageHead eyebrow="Activity" title="10K steps" back="/" art="steps" /><QueryState error={steps.error} onRetry={() => steps.refetch()} what="your steps" /></div>;

  const today = data.me.today?.steps ?? 0;
  const days = sevenDays(data.me.recent.map((r) => ({ date: r.date, steps: r.steps ?? (r.hit ? GOAL : 0) })), data.today);
  const activeDate = selectedDate && days.some((d) => d.date === selectedDate) ? selectedDate : data.today;
  const activeSteps = days.find((d) => d.date === activeDate)?.steps ?? 0;
  const top = Math.max(GOAL, ...days.map((d) => d.steps));
  const table = data.league ? (period === "week" ? data.league.week : data.league.today) : [];
  const gap = data.league?.nudge[period];
  const leaderSteps = Math.max(1, ...table.map((r) => r.steps));
  const meFirst = table[0]?.me;

  const submit = () => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) return toast.error("Enter the steps as a whole number");
    add.mutate(
      { add: n, ...(activeDate !== data.today ? { date: activeDate } : {}) },
      {
        onSuccess: () => {
          setValue("");
          if (activeDate !== data.today) toast.success(`Added ${fmt(n)} steps for ${dayLabel(activeDate)}`);
        },
        onError: (e) => toast.error(e.message),
      },
    );
  };

  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead eyebrow="Activity" title="10K steps" back="/" art="steps" />

      <div className="td-two">
        <div className="m3-stack" style={{ gap: 22, minWidth: 0 }}>
          <section aria-labelledby="steps-today" className="td-card">
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <h2 id="steps-today" className="m3-title" style={{ fontSize: 34, lineHeight: "38px", fontVariantNumeric: "tabular-nums" }}>{fmt(activeSteps)} <span className="m3-small" style={{ fontSize: 16 }}>/ 10,000</span></h2>
              <span className="m3-small" style={{ fontWeight: 600 }}>{activeDate === data.today ? "Today" : dayLabel(activeDate)}</span>
            </div>
            <span aria-hidden="true" style={{ height: 8, borderRadius: 4, background: "#EEF0F3" }}><span style={{ display: "block", height: 8, borderRadius: 4, width: `${Math.min(100, (100 * activeSteps) / GOAL)}%`, background: "var(--m3-primary)" }} /></span>
            <div role="group" aria-label="Day" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {days.map((d, i) => (
                <button
                  key={d.date}
                  type="button"
                  className="m3a-chip"
                  aria-pressed={d.date === activeDate}
                  style={{ height: 30, padding: "0 10px", fontSize: 12 }}
                  onClick={() => setSelectedDate(d.date)}
                >
                  {i === 6 ? "Today" : weekday(d.date)}
                </button>
              ))}
            </div>
            <form style={{ display: "flex", gap: 8, alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <label style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
                <span className="m3-small">Add steps from your phone&apos;s step counter</span>
                <input inputMode="numeric" placeholder="e.g. 2500" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ""))}
                  style={{ height: 44, borderRadius: 12, border: "1px solid var(--m3-outline)", padding: "0 12px", fontFamily: "inherit", fontSize: 15, background: "var(--m3-surface)" }} />
              </label>
              <Button type="submit" disabled={!value || add.isPending} style={{ height: 44 }}>Add</Button>
            </form>
          </section>

          {today >= GOAL && (
            <section className="td-card" style={{ flexDirection: "row", alignItems: "center", gap: 12, background: "var(--m3-success-container)" }}>
              <Lappy size={52} />
              <span style={{ display: "flex", flexDirection: "column" }}><b>10,000 today</b><span className="m3-small" style={{ color: "inherit" }}>That&apos;s your goal for the day. Anything more is a bonus.</span></span>
            </section>
          )}

          <section aria-labelledby="steps-week" className="td-sec">
            <div className="td-sech"><h2 id="steps-week">Last 7 days</h2></div>
            {days.every((d) => d.steps === 0) ? (
              <div className="td-card"><span className="m3-small">No steps added this week yet.</span></div>
            ) : <div className="td-card" style={{ gap: 10 }}>
              <div role="img" aria-label={days.map((d) => `${weekday(d.date)} ${fmt(d.steps)}`).join(", ")} style={{ position: "relative", height: 126, display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 8, alignItems: "end" }}>
                <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, bottom: `${(100 * GOAL) / top}%`, borderTop: "1px dashed #9AA0A6" }} />
                {days.map((d, i) => <span key={d.date} style={{ height: `${Math.max(3, (100 * d.steps) / top)}%`, borderRadius: 6, background: d.steps >= GOAL ? "var(--m3-primary)" : i === 6 ? "#4F9BCB" : "#B8D8EE" }} />)}
              </div>
              <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 8, textAlign: "center", fontSize: 12 }}>
                {days.map((d, i) => <span key={d.date} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums", color: d.steps >= GOAL ? "var(--m3-primary)" : "var(--m3-on-surface)" }}>{short(d.steps)}</span>
                  <span style={{ fontWeight: i === 6 ? 700 : 500, color: "var(--m3-on-surface-variant)" }}>{i === 6 ? "Today" : weekday(d.date)}</span>
                </span>)}
              </div>
            </div>}
          </section>
        </div>

        <div style={{ minWidth: 0 }}>
          {data.inLeague ? (
            <section aria-labelledby="steps-league" className="td-sec">
              <div className="td-sech" style={{ flexWrap: "wrap" }}>
                <h2 id="steps-league">Step league</h2>
                <div role="group" aria-label="Period" style={{ display: "flex", gap: 6 }}>
                  {(["week", "today"] as const).map((p) => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`m3-btn ${period === p ? "m3-btn-tonal" : "m3-btn-text"}`} style={{ height: 32, padding: "0 12px", fontSize: 13 }}>{p === "week" ? "This week" : "Today"}</button>)}
                </div>
              </div>
              <div className="td-card">
                <span className="m3-small">{gap ? `${fmt(gap.steps)} steps to pass ${gap.name} ${period === "week" ? "this week" : "today"}` : meFirst ? "You're leading. Enjoy the view." : table.length ? "" : "Nobody in the league has logged steps yet."}</span>
                {table.map((r, i) => {
                  const nudged = data.nudged.includes(r.email);
                  return (
                    <div key={r.email} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ width: 20, textAlign: "right", fontWeight: 600 }}>{i + 1}</span>
                      <Avatar name={r.name} size={32} />
                      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span style={{ fontWeight: r.me ? 700 : 500 }}>{r.me ? `${r.name} (you)` : r.name}</span><span className="m3-small">{fmt(r.steps)}</span></span>
                        <span aria-hidden="true" style={{ height: 6, borderRadius: 3, background: "#EEF0F3" }}><span style={{ display: "block", height: 6, borderRadius: 3, width: `${(100 * r.steps) / leaderSteps}%`, background: r.me ? "var(--m3-primary)" : "#9CCAE8" }} /></span>
                        {r.me && period === "week" && data.league && (
                          <span role="list" aria-label="Your steps each day this week" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {days.filter((d) => d.date >= data.league!.weekFrom).map((d) => (
                              <span role="listitem" key={d.date} className="m3-small" style={{ padding: "2px 8px", borderRadius: 8, background: d.steps >= GOAL ? "var(--m3-primary-container)" : "#F1F3F7", fontVariantNumeric: "tabular-nums" }}>
                                {d.date === data.today ? "Today" : weekday(d.date)} {fmt(d.steps)}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                      {!r.me && (
                        <button type="button" aria-pressed={nudged} aria-label={nudged ? `Nudged ${r.name}` : `Nudge ${r.name}`} disabled={nudged || nudge.isPending}
                          onClick={() => nudge.mutate({ email: r.email }, { onSuccess: () => toast.success(`Nudged ${r.name}`), onError: (e) => toast.error(e.message) })}
                          className={`m3-btn ${nudged ? "m3-btn-tonal" : "m3-btn-outlined"}`} style={{ height: 32, padding: "0 12px", fontSize: 13, flex: "none" }}>{nudged ? "Nudged" : "Nudge"}</button>
                      )}
                    </div>
                  );
                })}
                <p className="m3-small" style={{ margin: 0 }}>A nudge sends one friendly &ldquo;time for a walk?&rdquo; and only to people in the league, at most once a day each. You joined the league; leave it any time here.</p>
                <Button variant="text" style={{ alignSelf: "flex-start" }} disabled={league.isPending} onClick={() => league.mutate({ on: false }, { onError: (e) => toast.error(e.message) })}>Leave the league</Button>
              </div>
            </section>
          ) : (
            <section aria-labelledby="steps-join" className="td-sec">
              <div className="td-sech"><h2 id="steps-join">Step league</h2></div>
              <div className="td-card">
                <p className="m3-body" style={{ margin: 0 }}>Compare your week with others who join, and nudge each other. Leave any time.</p>
                <Button variant="tonal" style={{ alignSelf: "flex-start" }} disabled={league.isPending} onClick={() => league.mutate({ on: true }, { onError: (e) => toast.error(e.message) })}>Join the league</Button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
