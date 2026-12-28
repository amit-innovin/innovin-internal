"use client";
// Home (boards TodayPhone / TodayDesktop). Phone, top to bottom: greeting, attendance, Pinned, In the
// office, Today's snack, Up next, From the team, then Feedback, Speak up and Help. Desktop from 1100px:
// two columns (7 : 5) — attendance, Up next and From the team on the left; Pinned, In the office, the
// snack and the Feedback / Speak up tiles on the right. From 768px the desktop shell's behaviour
// applies: tiles link to their pages instead of opening sheets.
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, CircleHelp, ThumbsUp } from "lucide-react";
import { QueryState } from "@/components/m3";
import { SpeakUpIcon } from "@/components/m3/icons";
import { AccountButton, NotificationsBell } from "@/components/m3/app-shell";
import { Attendance } from "@/components/home/attendance";
import { Around } from "@/components/home/around";
import { Pinned } from "@/components/home/pinned";
import { SnackLine } from "@/components/home/snack-line";
import { FromTheTeam } from "@/components/home/team";
import { UpNext } from "@/components/home/up-next";
import { addDays } from "@/lib/office-days";
import { timeOfDayIST } from "@/lib/pace";
import { useDays, useFeed, useSnacks, useTea } from "@/lib/queries";

const longDate = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

function useMinWidth(px: number) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const q = window.matchMedia(`(min-width: ${px}px)`);
    const set = () => setOn(q.matches);
    set();
    q.addEventListener("change", set);
    return () => q.removeEventListener("change", set);
  }, [px]);
  return on;
}

// Who's in changes through the day: refresh while the page is in view, so arrivals show up.
function useRefreshWhileVisible(refetch: () => unknown, ms: number) {
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void refetch(); }, ms);
    return () => clearInterval(t);
  }, [refetch, ms]);
}

export function HomePage({ firstName, name, isAdmin }: { firstName: string; name: string; isAdmin: boolean }) {
  const days = useDays();
  const tea = useTea().data;
  const snacks = useSnacks();
  const feed = useFeed().data;
  const wide = useMinWidth(768);
  useRefreshWhileVisible(days.refetch, 60_000);
  const d = days.data;
  // "Request a fix" offers your last 3 fixable working days; early in a month some are last month's.
  const fixableHere = d ? d.days.filter((x) => x.fixable && x.working && !x.closed && !x.leave).length : 3;
  const prevMonth = d ? addDays(`${d.month}-01`, -1).slice(0, 7) : undefined;
  const prev = useDays(prevMonth, !!d && fixableHere < 3).data;

  if (days.isPending || days.isError || !d) {
    return <div className="m3 m3-page m3-today hm"><QueryState error={days.error} onRetry={() => days.refetch()} what="your day" /></div>;
  }
  const posts = feed?.posts ?? [];
  return (
    <div className="m3 m3-page m3-today hm">
      <div className="hm-grid">
        <div className="hm-col hm-col-main">
          <header className="hm-head">
            <span className="hm-grow">
              <span className="hm-eyebrow">{longDate(d.today)}</span>
              <h1 className="hm-h1">Good {timeOfDayIST(new Date())}, {firstName}</h1>
            </span>
            <span className="hm-head-end">
              <NotificationsBell />
              <AccountButton name={name} isAdmin={isAdmin} />
            </span>
          </header>
          <div className="hm-o-att"><Attendance days={d} prev={prev} wide={wide} /></div>
          <div className="hm-o-up"><UpNext days={d} tea={tea} snacks={snacks.data} posts={posts} /></div>
          <div className="hm-o-team"><FromTheTeam posts={posts} newIds={feed?.newIds ?? []} /></div>
        </div>
        <div className="hm-col hm-col-side">
          <div className="hm-o-pin"><Pinned days={d} wide={wide} /></div>
          <div className="hm-o-around"><Around days={d} wide={wide} /></div>
          {snacks.data && <div className="hm-o-snack"><SnackLine snacks={snacks.data} checkedIn={!!d.me} wide={wide} refetch={snacks.refetch} /></div>}
          <div className="hm-o-links hm-links">
            <Link href="/feedback" className="hm-linkcard">
              <span className="hm-linkcard-ic" style={{ background: "var(--m3-success-container)", color: "var(--m3-on-success-container)" }}><ThumbsUp size={20} aria-hidden="true" /></span>
              <span className="hm-grow"><b>Feedback</b><span className="hm-xs">Say what to fix, with your name</span></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
            <Link href="/grievances" className="hm-linkcard hm-speak">
              <span className="hm-linkcard-ic" style={{ background: "#3A374A", color: "#FFFFFF" }}><SpeakUpIcon size={20} /></span>
              <span className="hm-grow"><b>Speak up{wide ? "" : " anonymously"}</b><span className="hm-speak-sub">{wide ? "Anonymous" : "Admins see the day it was sent, never who sent it."}</span></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
            <Link href="/help" className="hm-linkcard hm-help">
              <span className="hm-linkcard-ic" style={{ background: "#EBEEF4", color: "#41474D" }}><CircleHelp size={20} aria-hidden="true" /></span>
              <span className="hm-grow"><b>How inhouse works</b><span className="hm-xs">Install guide, office days, tea rounds and privacy</span></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
