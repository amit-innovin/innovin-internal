"use client";
// Home › Up next (TodayPhone / TodayDesktop): the 8 am–8 pm day bar with today's things on it, then
// the tea round, announcements, the poll to answer, and the next event, each answerable in place.
// When everything you can answer today is done: "All done for today", with confetti once a day.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { celebrate } from "@/components/m3/celebrate";
import { PollOptions, RsvpButton } from "@/components/feed/post-card";
import { TeaActions, teaCopy, clock } from "@/components/snacks/tea";
import type { DaysView } from "@/lib/days";
import type { FeedPost } from "@/lib/feed";
import { upNextAnnouncements } from "@/lib/feed-rules";
import { barPct, eventsAhead, homeItems, istDay, istMinutes, pollToShow, todoState } from "@/lib/home";
import { boardHref, eventHref } from "@/lib/journey";
import type { Snacks, Tea } from "@/lib/queries";
import { teaToShow } from "@/lib/snacks-rules";

const ist = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...o }).format(new Date(iso));
const time = (iso: string) => ist(iso, { hour: "numeric", minute: "2-digit" });

function useMinutesNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(istMinutes(new Date().toISOString()));
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

// Confetti only when the last thing gets done while you're here, and only once a day.
function useAllDoneParty(allDone: boolean, today: string) {
  const was = useRef<boolean | null>(null);
  const banner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = was.current;
    was.current = allDone;
    if (!allDone || before !== false) return;
    const key = `inhouse:all-done:${today}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { /* still celebrate */ }
    celebrate(banner.current ?? undefined);
  }, [allDone, today]);
  return banner;
}

export function UpNext({ days, tea, snacks, posts }: { days: DaysView; tea?: Tea; snacks?: Snacks; posts: FeedPost[] }) {
  const now = useMinutesNow();
  const items = homeItems({ days, tea, snacks, posts });
  const { left, allDone } = todoState(items);
  const banner = useAllDoneParty(allDone, days.today);
  const copy = tea && teaToShow(tea, days.me?.mode === "office") ? teaCopy(tea) : null;
  const announcements = upNextAnnouncements(posts, days.today, Date.now(), 2);
  const poll = pollToShow(posts, days.today);
  const events = eventsAhead(posts, days.today, Date.now());
  const more = events.tomorrow || events.week;
  const nothing = !copy && !announcements.length && !poll && !events.next;
  return (
    <section aria-labelledby="hm-upnext" className="hm-sec">
      <div className="hm-sech">
        <h2 id="hm-upnext">Up next</h2>
        {items.some((i) => i.todo) && <span className="hm-left" data-done={allDone || undefined}>{allDone ? "All done" : `${left} to do`}</span>}
      </div>
      <div className="hm-card hm-upnext">
        {items.length > 0 && now !== null && (
          <div className="hm-daybar" role="list" aria-label="Today">
            <span className="hm-daybar-track" aria-hidden="true" />
            <span className="hm-daybar-past" aria-hidden="true" style={{ width: `${barPct(now)}%` }} />
            <span className="hm-daybar-now" aria-hidden="true" style={{ left: `${barPct(now)}%` }} />
            {items.map((i, k) => (
              <span key={i.key} role="listitem" aria-label={`${i.label}${i.done ? ", done" : ""}`} className="hm-mark" data-done={i.done || undefined} data-row={k % 2 || undefined} data-end={barPct(i.minutes) > 78 || undefined}
                style={{ left: `${barPct(i.minutes)}%` }}>
                <span className="hm-mark-dot" aria-hidden="true" />
                <span className="hm-mark-label" aria-hidden="true">{i.label}</span>
              </span>
            ))}
          </div>
        )}
        {copy && tea && (
          <div className="hm-row" style={{ alignItems: "flex-start" }}>
            <span className="hm-when"><b>{copy.at}</b><span className="hm-xs">by {clock(copy.round.closesAt)}</span></span>
            <span className="hm-grow" style={{ gap: 8 }}>
              <span><b>{copy.round.open && tea.mine === null ? "Tea round" : copy.title}</b><span className="hm-xs" style={{ display: "block" }}>{copy.line}</span></span>
              <TeaActions tea={tea} compact />
            </span>
          </div>
        )}
        {announcements.map((a) => (
          <Link key={a.id} href={boardHref(a.id)} className="hm-row">
            <span className="hm-when"><b>{istDay(a.at) === days.today ? "Today" : ist(a.at, { day: "numeric", month: "short" })}</b><span className="hm-xs" data-important={a.important || undefined}>{a.important ? "Important" : a.tag || "Announcement"}</span></span>
            <span className="hm-grow"><b>{a.title}</b>{a.body && <span className="hm-xs hm-ellipsis">{a.body}</span>}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        ))}
        {poll && (
          <div className="hm-row" style={{ alignItems: "flex-start" }}>
            <span className="hm-when">
              <b>{poll.closesAt ? (istDay(poll.closesAt) === days.today ? "Today" : ist(poll.closesAt, { weekday: "short", day: "numeric" })) : "Open"}</b>
              <span className="hm-xs">{poll.closesAt ? `closes ${time(poll.closesAt)}` : "poll"}</span>
            </span>
            <span className="hm-grow" style={{ gap: 8 }}><b>Poll: {poll.question}</b><PollOptions post={poll} compact /></span>
          </div>
        )}
        {events.next && (
          <div className="hm-row">
            <span className="hm-when"><b>{istDay(events.next.startsAt) === days.today ? "Today" : ist(events.next.startsAt, { weekday: "short", day: "numeric" })}</b><span className="hm-xs">{time(events.next.startsAt)}</span></span>
            <Link href={eventHref(events.next.id)} className="hm-grow">
              <b>{events.next.title}</b>
              <span className="hm-xs">{[events.next.location, events.next.going > 0 ? `${events.next.going} going` : ""].filter(Boolean).join(" · ")}</span>
            </Link>
            <RsvpButton post={events.next} />
          </div>
        )}
        {more > 0 && (
          <Link href="/feed/events" className="hm-row hm-row-more">
            <span className="hm-when" />
            <span className="hm-grow">{[events.tomorrow ? `${events.tomorrow} more ${events.tomorrow === 1 ? "event" : "events"} tomorrow` : "", events.week ? `${events.week} this week` : ""].filter(Boolean).join(", ")}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        )}
        {nothing && <div className="hm-row"><span className="hm-grow"><b>Nothing coming up</b></span></div>}
      </div>
      {allDone && (
        <div ref={banner} role="status" className="hm-alldone">
          <Check size={22} strokeWidth={2.6} aria-hidden="true" />
          {/* Owner decision (30 Dec 2026): "Enjoy the tea" only when you said yes to tea; otherwise a plain sign-off. */}
          <b>{tea?.mine === true ? "All done for today. Enjoy the tea." : "All done for today. Have a great day."}</b>
        </div>
      )}
    </section>
  );
}
