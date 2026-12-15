"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, Check, ChevronRight, CircleHelp, Footprints, ThumbsUp, Wifi } from "lucide-react";
import { toast } from "sonner";
import { Button, QueryState } from "@/components/m3";
import { SpeakUpIcon } from "@/components/m3/icons";
import { AccountButton, NotificationsBell } from "@/components/m3/app-shell";
import { PollOptions, PostCard } from "@/components/feed/post-card";
import { teaCopy } from "@/components/snacks/tea";
import { celebrate } from "@/components/m3/celebrate";
import { SnackLine } from "@/components/home/snack-line";
import { RollingNumber } from "@/components/m3/rolling-number";
import { Attendance } from "@/components/home/attendance";
import { InOffice } from "@/components/home/in-office";
import type { DaysView } from "@/lib/days";
import { useInstantAction } from "@/lib/actions";
import { celebrateOnce } from "@/lib/celebrate";
import { boardHref } from "@/lib/journey";
import { applyPlan, canPlanDay, officeDaysLine, planToast, timeOfDayIST, weekStrip, type PlanVars, type WeekDay } from "@/lib/pace";
import { teaToShow } from "@/lib/snacks-rules";
import { useLastCheck } from "@/lib/wifi-last";
import { wifiVerdict } from "@/lib/wifi-rules";
import { TeaError, useAnswerTea, useDays, useFeed, useRsvp, useSnacks, useSteps, useTea, queryKeys, type FeedPost, type Snacks, type Tea } from "@/lib/queries";
import { dayMarks, dayPct, istDate, istMinutes, justFinished, leftText, moreEvents, moreEventsLine, progress, todoItems, upNextItems, type DayMark, type TodoItem } from "@/lib/up-next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { readError, send } from "@/lib/fetcher";

// Today (design: https://claude.ai/artifact/1cR9t8dgrFiqAPsFeV1kPo). Apple Health's Summary
// structure in Material 3: a large title and attendance, then sections with bold headers.
// Everything acts in place; a section's header or a card's label opens the full page.

const IST = "Asia/Kolkata";
const longDate = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const at = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, ...o }).format(new Date(iso));
const fmt = (n: number) => n.toLocaleString("en-IN");
const Chevron = () => <ChevronRight size={16} aria-hidden="true" />;

function Section({ title, label, end, children, tone }: { title: ReactNode; label: string; end?: ReactNode; children: ReactNode; tone?: string }) {
  return (
    <section aria-label={label} className="td-sec">
      <div className="td-sech"><h2 style={tone ? { color: tone } : undefined}>{title}</h2>{end}</div>
      {children}
    </section>
  );
}

// ---- Large title + check-in ----

function Title({ firstName, name, isAdmin, days }: { firstName: string; name: string; isAdmin: boolean; days: DaysView }) {
  return (
    <>
      <header className="td-title">
        <div className="td-title-text">
          <span className="td-eyebrow">{longDate(days.today)}</span>
          <h1 className="td-h1">Good {timeOfDayIST(new Date())}, {firstName}</h1>
        </div>
        <div className="td-title-end td-phone-only" style={{ gap: 8 }}>
          <NotificationsBell />
          <AccountButton name={name} isAdmin={isAdmin} />
        </div>
      </header>
      <Attendance days={days} />
    </>
  );
}

// ---- Pinned: Apple Health-style summary cards ----

function PinHead({ href, color, icon, label, when }: { href: string; color: string; icon: ReactNode; label: string; when: string }) {
  return <Link href={href} className="td-pinhd" style={{ color }}>{icon}{label}<span className="td-pinwhen">{when}<Chevron /></span></Link>;
}

const DOT: Record<WeekDay["state"], React.CSSProperties> = {
  done: { background: "#65587B", color: "#FFFFFF", border: 0 },
  remote: { background: "var(--m3-surface-variant)", color: "var(--m3-on-surface-variant)", border: 0 },
  planned: { color: "#65587B", border: "2px solid #65587B" },
  leave: { background: "var(--m3-tertiary-container)", color: "var(--m3-on-tertiary-container)", border: 0 },
  off: { color: "var(--m3-outline)", border: "1px solid transparent" },
  empty: { color: "var(--m3-outline)", border: "1.5px dashed var(--m3-outline-variant)" },
};

function OfficeDaysPin({ days }: { days: DaysView }) {
  const plan = useInstantAction<PlanVars, DaysView>({
    feature: "today",
    queryKey: queryKeys.days("current"),
    request: (v) => ({ url: "/api/days/plan", method: "PATCH", json: v }),
    apply: applyPlan,
    reverse: (v) => ({ date: v.date, planned: !v.planned }),
    message: planToast,
  });
  const { count, target, line: pace } = officeDaysLine(days);
  return (
    <div className="td-pin td-wide">
      <PinHead href="/days" color="#65587B" icon={<CalendarDays size={16} strokeWidth={2.2} aria-hidden="true" />} label="Office days" when="This week" />
      <span><span className="td-big">{count}</span>{target ? <span className="td-unit"> of {target}</span> : null}</span>
      <div className="td-week" role="group" aria-label={pace}>
        {weekStrip(days).map((d) => {
          const row = days.days.find((x) => x.date === d.date);
          const canPlan = canPlanDay(days, d.date);
          const style = { ...DOT[d.state], ...(d.today ? { outline: "2px solid var(--m3-on-surface)", outlineOffset: 2 } : {}) };
          return (
            <span key={d.date} className="td-day" style={{ fontWeight: d.today ? 800 : 500 }}>
              {canPlan
                ? <button type="button" className="td-dot" style={style} aria-pressed={!!row?.planned} aria-label={`${d.label} ${d.day}: ${row?.planned ? "planned, tap to unplan" : "tap to plan"}`}
                  onClick={() => plan({ date: d.date, planned: !row?.planned })}>{d.day}</button>
                : <span className="td-dot" style={style} aria-label={`${d.label} ${d.day}: ${d.state}`}>{d.day}</span>}
              {d.label}
            </span>
          );
        })}
      </div>
      <span className="m3-small">{pace}</span>
    </div>
  );
}

function useAddSteps() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (add: number) => {
      const res = await send("/api/steps", { method: "POST", json: { add } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["steps"] }),
  });
}

function StepsPin() {
  const data = useSteps().data;
  const steps = data?.me;
  const add = useAddSteps();
  const [value, setValue] = useState("");
  const today = steps?.today?.steps ?? 0;
  const pct = Math.min(1, today / 10_000);
  // Today resets every morning, so the week's total shows what you've already logged
  // (the same 7 days as the Steps page; a day marked "hit" without a count counts as 10,000).
  const weekStart = data ? new Date(Date.parse(`${data.today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10) : "";
  const week = (steps?.recent ?? []).filter((r) => r.date >= weekStart).reduce((n, r) => n + (r.steps ?? (r.hit ? 10_000 : 0)), 0);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = value.replace(/,/g, "").trim();
    const n = /^\d+$/.test(clean) ? Number(clean) : 0;
    if (!n) return toast.error("Enter a positive step count");
    add.mutate(n, { onSuccess: () => setValue(""), onError: (err) => toast.error(err.message) });
  };
  return (
    <div className="td-pin td-wide">
      <PinHead href="/steps" color="var(--m3-success)" icon={<Footprints size={16} strokeWidth={2.2} aria-hidden="true" />} label="10K steps" when="Today" />
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <span style={{ display: "flex", flexDirection: "column" }}>
            <span><RollingNumber className="td-big" value={today} unit="steps today" /> <span className="td-unit" aria-hidden="true">steps today</span></span>
            {week > 0 && <span className="m3-small">{fmt(week)} this week</span>}
          </span>
          <form onSubmit={submit} style={{ display: "flex", gap: 6 }}>
            <label className="sr-only" htmlFor="td-steps">Add steps from your phone&apos;s counter</label>
            <input id="td-steps" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Add steps"
              style={{ width: 0, flex: "1 1 72px", maxWidth: 110, height: 34, borderRadius: 10, border: "1px solid var(--m3-outline)", padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--m3-surface)" }} />
            <Button type="submit" variant="tonal" disabled={!value || add.isPending} style={{ height: 34, padding: "0 12px", fontSize: 13, background: "var(--m3-success-container)", color: "var(--m3-on-success-container)" }}>Add</Button>
          </form>
        </span>
        <div role="progressbar" aria-label="Steps toward 10,000" aria-valuemin={0} aria-valuemax={10000} aria-valuenow={Math.min(today, 10000)} style={{ height: 6, borderRadius: 3, background: "var(--m3-surface-variant)", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${pct * 100}%`, background: "var(--m3-success)", transition: "width var(--m3-dur) var(--m3-spring)" }} />
        </div>
      </div>
    </div>
  );
}

function WifiPin() {
  const last = useLastCheck();
  const slow = last ? wifiVerdict({ down: last.down, up: last.up ?? 0, delayMs: last.delayMs ?? 0 }) === "slow" : false;
  const checkedAt = last ? (istDate(last.at) === istDate(new Date().toISOString()) ? at(last.at, { hour: "numeric", minute: "2-digit" }) : at(last.at, { day: "numeric", month: "short" })) : "";
  return (
    <div className="td-pin">
      <PinHead href="/wifi" color="var(--m3-primary)" icon={<Wifi size={16} strokeWidth={2.2} aria-hidden="true" />} label="Office Wi-Fi" when="Check" />
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 110px" }}>
          {last ? (
            <span role="status" aria-label={`Last check ${fmt(Math.round(last.down))} Mbps, ${slow ? "slow" : "good"}, ${checkedAt}`}>
              <span><span className="td-big">{fmt(Math.round(last.down))}</span> <span className="td-unit">Mbps</span></span>
              <span className="m3-small" style={{ display: "block", color: slow ? "var(--m3-on-warn-container)" : undefined }}>{slow ? "Slow" : "Good"} · {checkedAt}</span>
            </span>
          ) : <span className="m3-small">Slow? Run a quick check.</span>}
          <Link href="/wifi?check=1" className="m3-btn m3-btn-tonal" style={{ alignSelf: "flex-start", height: 34, padding: "0 14px", fontSize: 13 }}>{last ? "Check again" : "Check now"}</Link>
        </span>
        <svg aria-hidden="true" width="56" height="48" viewBox="0 0 64 56" style={{ flex: "none" }}><rect x="2" y="40" width="10" height="14" rx="3" fill="#9CCBEA" /><rect x="18" y="30" width="10" height="24" rx="3" fill="#9CCBEA" /><rect x="34" y="18" width="10" height="36" rx="3" fill="#DDE7F0" /><rect x="50" y="4" width="10" height="50" rx="3" fill="#DDE7F0" /></svg>
      </div>
    </div>
  );
}

// ---- Up next, with your day on top ----
// The bar covers the working day, 8 am to 8 pm, with a now needle and a mark for each thing on
// today (filled once done). Below it, everything acts in place. The header counts what's left.

function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  return now;
}

function DayBar({ marks, now }: { marks: DayMark[]; now: number | null }) {
  const nowPct = now === null ? null : dayPct(istMinutes(new Date(now).toISOString()));
  return (
    <div className="td-daybar">
      <span aria-hidden="true" className="td-daybar-track" />
      {nowPct !== null && <span aria-hidden="true" className="td-daybar-past" style={{ width: `${nowPct}%` }} />}
      {nowPct !== null && <span aria-hidden="true" className="td-daybar-now" style={{ left: `${nowPct}%` }} />}
      <ul aria-label="Your day" className="td-daybar-marks">
        {marks.map((m) => (
          <li key={m.key} aria-label={m.key === "mark" ? `${m.done ? "Marked" : "Mark attendance"}, ${m.done ? "done" : "to do"}` : `${m.label.split(" ")[0]}, ${m.time}${m.done ? ", done" : ""}`} data-done={m.done || undefined}
            className={`td-mark${m.row ? " td-mark-low" : ""}${m.pct > 75 ? " td-mark-end" : ""}`} style={{ left: `${m.pct}%` }}>
            <span aria-hidden="true" className="td-mark-dot" />
            <span aria-hidden="true" className="td-mark-label">{m.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// "16:00" → "4:00", as the board writes the tea round's time.
const hm = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}`; };

function TeaRow({ tea }: { tea: Tea }) {
  const answer = useAnswerTea();
  const copy = teaCopy(tea);
  if (!copy) return null;
  const r = copy.round;
  // A round that closed (or moved on) while the page was open isn't an error: the refetch shows it.
  const send = (going: boolean) => {
    if (tea.mine === going) return;
    answer.mutate({ round: r.id, going }, { onError: (e) => { if (!(e instanceof TeaError && (e.code === "closed" || e.code === "wrong-round"))) toast.error(e.message); } });
  };
  const busy = answer.isPending || !r.open;
  return (
    <div className="td-row" style={{ alignItems: "flex-start" }}>
      <span className="td-when"><b>{hm(r.at)}</b><span className="m3-small">by {hm(r.closesAt)}</span></span>
      <span className="td-grow" style={{ gap: 8 }}>
        <span style={{ display: "flex", flexDirection: "column" }}><b>{tea.mine === null && r.open ? "Tea round" : copy.title}</b><span className="m3-small">{copy.line}</span></span>
        <span style={{ display: "flex", gap: 8 }}>
          <Button variant={tea.mine === true ? "filled" : "tonal"} aria-pressed={tea.mine === true} disabled={busy} style={{ flex: 1, height: 38 }} onClick={() => send(true)}>{tea.mine === true ? "You're in" : "Yes please"}</Button>
          <Button variant="outlined" aria-pressed={tea.mine === false} disabled={busy} style={{ flex: 1, height: 38, ...(tea.mine === false ? { background: "var(--m3-on-surface-variant)", color: "#FFFFFF", borderColor: "transparent" } : {}) }} onClick={() => send(false)}>Skip</Button>
        </span>
      </span>
    </div>
  );
}

function UpNext({ days, tea, snacks, posts }: { days: DaysView; tea?: Tea; snacks?: Snacks; posts: FeedPost[] }) {
  const rsvp = useRsvp();
  const now = useNow();
  const at0 = now ?? Date.parse(`${days.today}T00:00:00+05:30`);
  // The poll on screen stays there after you vote, so its results show in place.
  const [keptPoll, setKeptPoll] = useState<string | null>(null);
  const { announcements, polls, event } = upNextItems(posts, days.today, at0, keptPoll ? [keptPoll] : []);
  if (polls[0] && polls[0].id !== keptPoll) setKeptPoll(polls[0].id);

  const checkedIn = !!days.me;
  const teaRow = teaToShow(tea, checkedIn) && tea?.round ? tea : null;
  const snackRow = snacks && snacks.shelf.length > 0 ? snacks : null;
  const voted = (p: (typeof polls)[number]) => p.options.some((o) => o.mine);
  const items = todoItems({
    tea: teaRow?.round ? { id: teaRow.round.id, open: teaRow.round.open, answered: teaRow.mine !== null } : null,
    polls: polls.map((p) => ({ id: p.id, voted: voted(p) })),
    event: event ? { id: event.id, going: event.mine } : null,
    snack: snackRow ? { open: checkedIn && snackRow.today.open, picked: !!snackRow.today.mine } : null,
  });
  const { left } = progress(items);
  const itemsKey = items.map((i) => `${i.id}=${i.status}`).join("|");
  const todayPoll = polls.find((p) => p.closesAt && istDate(p.closesAt) === days.today);
  const marks = dayMarks({
    marked: !!days.me,
    snack: snackRow ? { cutoff: snackRow.today.orderAt, picked: !!snackRow.today.mine } : null,
    tea: teaRow?.round ? { at: teaRow.round.at, answered: teaRow.mine !== null } : null,
    poll: todayPoll?.closesAt ? { closesAt: todayPoll.closesAt, voted: voted(todayPoll) } : null,
  });
  const more = moreEventsLine(moreEvents(posts.filter((p): p is Extract<FeedPost, { type: "event" }> => p.type === "event"), event?.id ?? null, days.today, at0));

  // All done: only when your answer clears the last shown thing on this page (see justFinished).
  // Nothing is recorded until the real time is known, so the first paint's guesses never count.
  const prev = useRef<TodoItem[] | null>(null);
  const latest = useRef(items);
  latest.current = items;
  const [cheer, setCheer] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const ready = now !== null;
  useEffect(() => {
    if (!ready) return;
    const next = latest.current;
    if (justFinished(prev.current, next)) {
      setCheer(true);
      if (celebrateOnce("today-all-done", days.today, localStorage)) celebrate(card.current ?? undefined);
    }
    prev.current = next;
  }, [ready, itemsKey, days.today]);

  return (
    <Section title="Up next" label="Up next"
      end={<span style={{ fontSize: 13, fontWeight: 700, color: left ? "var(--m3-on-surface-variant)" : "var(--m3-success)" }}>{leftText(left)}</span>}>
      <div ref={card} className="td-card td-list td-upnext">
        <DayBar marks={marks} now={now} />
        {teaRow && <TeaRow tea={teaRow} />}
        {announcements.map((a) => (
          <Link key={a.id} href={boardHref(a.id)} className="td-row">
            <span className="td-when">
              <b>{istDate(a.at) === days.today ? "Today" : at(a.at, { day: "numeric", month: "short" })}</b>
              <span className="m3-small">{a.important ? "Important" : a.tag || "Announcement"}</span>
            </span>
            <span className="td-grow">
              <b>{a.title}</b>
              <span className="m3-small" style={a.body ? { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } : undefined}>
                {a.body || (a.authorName ? `Announcement from ${a.authorName}` : "Announcement")}
              </span>
            </span>
            <Chevron />
          </Link>
        ))}
        {polls.map((p) => (
          <div key={p.id} className="td-row" style={{ alignItems: "flex-start" }}>
            <span className="td-when">
              <b>{!p.closesAt ? "Open" : istDate(p.closesAt) === days.today ? "Today" : at(p.closesAt, { weekday: "short" })}</b>
              <span className="m3-small">{p.closesAt ? `closes ${at(p.closesAt, { hour: "numeric", minute: "2-digit" })}` : "poll"}</span>
            </span>
            <span role="group" aria-label={`Poll: ${p.question}`} className="td-grow" style={{ gap: 8 }}>
              <b>Poll: {p.question}</b>
              <PollOptions post={p} compact />
            </span>
          </div>
        ))}
        {event && (
          <div className="td-row">
            <span className="td-when"><b>{istDate(event.startsAt) === days.today ? "Today" : at(event.startsAt, { weekday: "short", day: "numeric" })}</b><span className="m3-small">{at(event.startsAt, { hour: "numeric", minute: "2-digit" })}</span></span>
            <Link href={`/feed/events/${event.id}`} className="td-grow"><b>{event.title}</b>{event.location && <span className="m3-small">{event.location}</span>}</Link>
            <Button variant={event.mine ? "tonal" : "filled"} aria-pressed={event.mine} style={{ height: 36, padding: "0 14px", flex: "none", ...(event.mine ? { background: "var(--m3-success-container)", color: "var(--m3-on-success-container)" } : {}) }} disabled={rsvp.isPending}
              onClick={() => rsvp.mutate({ eventId: event.id, going: !event.mine }, { onError: (err) => toast.error(err.message) })}>{event.mine ? "Going" : "I'm in"}</Button>
          </div>
        )}
        {more && (
          <Link href="/feed" className="td-row td-more"><span className="td-when" /><span className="td-grow">{more}</span><span aria-hidden="true">›</span></Link>
        )}
        {!teaRow && !announcements.length && !polls.length && !event && (
          <div className="td-row"><span className="td-grow"><b>Nothing coming up</b></span></div>
        )}
      </div>
      {cheer && left === 0 && (
        <div role="status" className="td-alldone">
          <Check size={22} strokeWidth={2.6} aria-hidden="true" />
          <b>All done for today. Enjoy the tea.</b>
        </div>
      )}
    </Section>
  );
}

// ---- From the team ----

function FromTheTeam({ posts, newIds }: { posts: FeedPost[]; newIds: string[] }) {
  const fresh = posts.filter((p) => newIds.includes(p.id));
  const show = (fresh.length ? fresh : posts).slice(0, 3);
  if (!show.length) return null;
  return (
    <Section label="From the team" title={<>From the team{fresh.length > 0 && <span className="m3-chip" style={{ background: "var(--m3-primary-container)", color: "var(--m3-on-primary-container)" }}>{fresh.length} new</span>}</>}
      end={<Link href="/feed" className="m3-btn m3-btn-text">Open Feed</Link>}>
      <div className="td-team">
        {show.map((p) => <PostCard key={p.id} item={p} style={{ height: "100%", boxShadow: "none" }} />)}
      </div>
    </Section>
  );
}

// Page order (boards TodayPhone / TodayDesktop). Phones: header and attendance, Pinned, In the
// office, Today's snack, Up next, From the team, Speak up, Help. From 1100px, 7 : 5 columns by grid
// areas, so the DOM keeps the phone order: left is the header card, Up next and From the team;
// right is Pinned, In the office, Today's snack, Speak up and Help.
export function HomePage({ firstName, name, isAdmin }: { firstName: string; name: string; isAdmin: boolean }) {
  const days = useDays();
  const tea = useTea().data;
  const snacks = useSnacks().data;
  const feed = useFeed().data;
  const posts = feed?.posts ?? [];
  if (days.isPending || days.isError) {
    return <div className="m3 m3-page m3-today m3-stack"><QueryState error={days.error} onRetry={() => days.refetch()} what="your day" /></div>;
  }
  const d = days.data;
  return (
    <div className="m3 m3-page m3-today m3-stack td-home">
      <div className="td-g-head">
        <Title firstName={firstName} name={name} isAdmin={isAdmin} days={d} />
      </div>
      <div className="td-g-side">
        <Section title="Pinned" label="Pinned">
          <div className="td-pins">
            <OfficeDaysPin days={d} />
            <WifiPin />
            <StepsPin />
          </div>
        </Section>
        <InOffice days={d} />
        {snacks && snacks.shelf.length > 0 && (
          <Section title="Today's snack" label="Today's snack">
            <SnackLine today={d.today} checkedIn={!!d.me} snacks={snacks} />
          </Section>
        )}
      </div>
      <div className="td-g-main">
        <UpNext days={d} tea={tea} snacks={snacks} posts={posts} />
        <FromTheTeam posts={posts} newIds={feed?.newIds ?? []} />
      </div>
      <div className="td-g-foot td-foot">
        <Link href="/feedback" className="td-card" style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <span className="m3-icon m3-tone-success"><ThumbsUp size={20} aria-hidden="true" /></span>
          <span className="td-grow"><b style={{ fontSize: 16 }}>Feedback</b><span className="m3-small">Say what we should fix or try. Everyone sees it.</span></span>
          <Chevron />
        </Link>
        <Link href="/grievances" className="td-speak">
          <span className="m3-icon" style={{ background: "#3A374A", color: "#FFFFFF" }}><SpeakUpIcon size={20} /></span>
          <span className="td-grow"><b style={{ fontSize: 16 }}>Speak up anonymously</b><span style={{ fontSize: 13, color: "#C9C6D6" }}>Admins see the day it was sent, never who sent it.</span></span>
          <Chevron />
        </Link>
        <Link href="/help" className="td-card" style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <span className="m3-icon m3-tone-neutral"><CircleHelp size={20} aria-hidden="true" /></span>
          <span className="td-grow"><b style={{ fontSize: 16 }}>How inhouse works</b><span className="m3-small">Install guide, office days, tea rounds and privacy</span></span>
          <Chevron />
        </Link>
      </div>
    </div>
  );
}

