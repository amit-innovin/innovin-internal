"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { QueryState } from "@/components/m3";
import { useSteps } from "@/lib/queries";
import { sevenDays } from "@/lib/steps-rules";
import { AddSteps, useAddSteps } from "./add-steps";
import { League } from "./league";
import { GOAL, StepsRing, dayName, fmt, leagueRank } from "./ring";
import { WeekChart } from "./week-chart";

// Steps opens from Browse and from Home's 10K tile: back returns to wherever you came from,
// and to Browse when the page was opened directly.
function Head() {
  const router = useRouter();
  return (
    <header className="st-head">
      <Link href="/browse" className="m3-btn m3-btn-text st-back st-phone" aria-label="Back"
        onClick={(e) => { if (window.history.length > 1) { e.preventDefault(); router.back(); } }}><ArrowLeft size={24} aria-hidden="true" /></Link>
      <div>
        <span className="st-eyebrow"><span className="st-desk"><Link href="/browse">Browse</Link> / </span>Activity</span>
        <h1 className="td-h1">10K steps</h1>
      </div>
    </header>
  );
}

// 10K steps: a ring for the picked day, quick adds, the last 7 days, and the opt-in league.
export function StepsPage() {
  const steps = useSteps();
  const addSteps = useAddSteps();
  const [picked, setPicked] = useState<string | null>(null);
  const data = steps.data;
  if (!data?.me) return <div className="m3 m3-page m3-stack"><Head /><QueryState error={steps.error} onRetry={() => steps.refetch()} what="your steps" /></div>;

  const days = sevenDays(data.me.recent.map((r) => ({ date: r.date, steps: r.steps ?? (r.hit ? GOAL : 0) })), data.today);
  const date = picked && days.some((d) => d.date === picked) ? picked : data.today;
  const onDay = days.find((d) => d.date === date)?.steps ?? 0;
  const label = dayName(date, data.today);
  const rank = leagueRank(data);
  const hitToday = (data.me.today?.steps ?? 0) >= GOAL;

  return (
    <div className="m3 m3-page m3-stack st-page">
      <Head />
      <div className="st-grid">
        <div className="st-col">
          <section aria-label={`${label}: ${fmt(onDay)} steps`} className="st-card st-ringcard">
            <StepsRing steps={onDay} label={label} />
            <div className="st-chips">
              {data.me.streak > 0 && <span className="st-chip" style={{ background: "#FFE8CC", color: "#4A2800" }}>🔥 {data.me.streak}-day streak</span>}
              {rank && <span className="st-chip" style={{ background: "#CAE6FF", color: "#001E30" }}>#{rank} this week</span>}
            </div>
          </section>
          {hitToday && date === data.today && (
            <section className="st-card st-hit">
              <span aria-hidden="true" style={{ fontSize: 36 }}>🎉</span>
              <span><b>10,000 today</b><br /><span>That&apos;s your goal. Anything more is a bonus.</span></span>
            </section>
          )}
          <AddSteps data={data} date={date} label={date === data.today ? "today" : label.split(",")[0]!} onAdd={addSteps} />
        </div>
        <div className="st-col"><WeekChart days={days} today={data.today} selected={date} onSelect={setPicked} /></div>
        <div className="st-col"><League data={data} /></div>
      </div>
    </div>
  );
}
