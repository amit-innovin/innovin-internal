"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { CalendarDays, ChevronRight, CircleHelp, Footprints, LoaderCircle, MapPin, Palmtree, ThumbsUp, Wifi } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Button, QueryState } from "@/components/m3";
import { SpeakUpIcon } from "@/components/m3/icons";
import { AccountButton, NotificationsBell } from "@/components/m3/app-shell";
import { PostCard } from "@/components/feed/post-card";
import { clock, TeaActions, teaCopy } from "@/components/snacks/tea";
import { SnackThumb } from "@/components/snacks/snack-images";
import { timeIST, useCheckIn } from "@/components/home/check-in";
import { SayHiSheet, useSayHiSetting } from "@/components/home/say-hi";
import type { DaysView } from "@/lib/days";
import { upNextAnnouncements } from "@/lib/feed-rules";
import { boardHref } from "@/lib/journey";
import { displayBalances } from "@/lib/leave";
import { paceVerdict, plannedCount, timeOfDayIST, weekStrip, type WeekDay } from "@/lib/pace";
import { teaToShow } from "@/lib/snacks-rules";
import { useLastCheck } from "@/lib/wifi-last";
import { wifiVerdict } from "@/lib/wifi-rules";
import { useAround, useDays, useFeed, useLeaveBalances, useMarkDay, usePlanDay, useRsvp, useSnacks, useSnackWrite, useSteps, useTea, type FeedPost, type Snacks, type Tea } from "@/lib/queries";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { readError, send } from "@/lib/fetcher";

// Today (design: https://claude.ai/artifact/1cR9t8dgrFiqAPsFeV1kPo). Apple Health's Summary
// structure in Material 3: a large title, the Your day ribbon, then sections with bold headers.
// Everything acts in place; a section's header or a card's label opens the full page.

const IST = "Asia/Kolkata";
const longDate = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const at = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, ...o }).format(new Date(iso));
const istDate = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);
const istHours = (iso: string) => { const d = new Date(Date.parse(iso) + 5.5 * 3600_000); return d.getUTCHours() + d.getUTCMinutes() / 60; };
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

function Title({ firstName, name, isAdmin, days, check }: { firstName: string; name: string; isAdmin: boolean; days: DaysView; check: ReturnType<typeof useCheckIn> }) {
  const mark = useMarkDay();
  const me = days.me;
  const showManualRow = !me && check.step !== "success" && check.step !== "remote" && check.step !== "closed" && !check.problem;
  const modeLabel = me?.mode === "remote" ? "Remote" : "In office";
  const statusText = me
    ? me.mode === "office" && me.officeAt
      ? `In office · ${timeIST(me.officeAt)} (remote ${timeIST(me.at)})${me.checkedOut ? " · Checked out" : ""}`
      : `${modeLabel} · ${timeIST(me.at)}${me.checkedOut ? " · Checked out" : ""}`
    : "";
  return (
    <>
      <header className="td-title">
        <div className="td-title-text">
          <span className="td-eyebrow">{longDate(days.today)}</span>
          <h1 className="td-h1">Good {timeOfDayIST(new Date())}, {firstName}</h1>
        </div>
        {showManualRow && (
          <div className="td-checkin-lg">
            <span className="m3-small" style={{ textAlign: "right" }}>
              {check.step === "checking" ? "Checking your office location…" : days.isOfficeDayToday ? "One of your office days." : "Not checked in yet."}
            </span>
            {check.canRemote && (
              <Button className="m3-btn-lg" variant="tonal" disabled={mark.isPending} onClick={check.checkInRemote} style={{ height: 48, borderRadius: 16, padding: "0 20px" }}>
                Check in remotely
              </Button>
            )}
            <Button className="m3-btn-lg" variant="outlined" disabled={check.busy} onClick={() => void check.checkIn()} style={{ height: 48, borderRadius: 16, padding: "0 18px" }}>
              {check.busy ? <LoaderCircle size={18} className="m3-spin" aria-hidden="true" /> : <MapPin size={18} aria-hidden="true" />}Check in at office
            </Button>
          </div>
        )}
        <div className="td-title-end td-phone-only" style={{ gap: 8 }}>
          <NotificationsBell />
          <AccountButton name={name} isAdmin={isAdmin} />
        </div>
      </header>
      {showManualRow && (
        <div className="td-phone-only td-status" style={{ gap: 8 }}>
          {check.canRemote && (
            <Button variant="filled" disabled={mark.isPending} onClick={check.checkInRemote}>Check in remotely</Button>
          )}
          <Button variant="outlined" disabled={check.busy} onClick={() => void check.checkIn()}>
            {check.busy ? <LoaderCircle size={16} className="m3-spin" aria-hidden="true" /> : <MapPin size={16} aria-hidden="true" />}Check in at office
          </Button>
        </div>
      )}
      {me && (
        <div className="td-status">
          <span className={`m3-chip ${me.mode === "office" ? "m3-chip-success" : "m3-chip-neutral"} m3-chip-enter`}
            style={me.mode === "remote" ? { background: "#D3E5F5", color: "#0C1D29" } : undefined}>{statusText}</span>
          {me.mode === "remote" && !me.checkedOut && (
            <Button variant="tonal" style={{ height: 36, padding: "0 14px" }} disabled={check.busy}
              onClick={() => void check.checkIn()}>
              {check.busy ? <LoaderCircle size={15} className="m3-spin" aria-hidden="true" /> : <MapPin size={15} aria-hidden="true" />}At the office
            </Button>
          )}
          <Button variant="text" style={{ height: 36, padding: "0 10px" }} aria-label="Change today's status" disabled={mark.isPending}
            onClick={check.clearToday}>Change</Button>
        </div>
      )}
      {check.step === "checking" && !me && <div role="status" className="td-status m3-small"><LoaderCircle size={18} className="m3-spin" aria-hidden="true" />Checking your office location…</div>}
      {check.step === "success" && !me && <div role="status" className="td-status"><span className="m3-chip m3-chip-success">You&apos;re in{check.autoCheckedIn ? " · automatic check-in" : ""}</span></div>}
      {check.step === "remote" && !me && <div role="status" className="td-status"><span className="m3-chip" style={{ background: "#D3E5F5", color: "#0C1D29" }}>Working remotely</span></div>}
      {check.problem && (
        <div role={check.step === "closed" ? "status" : "alert"} className="td-card" style={{ background: check.step === "closed" ? "var(--m3-surface)" : "var(--m3-warn-container)", color: check.step === "closed" ? "var(--m3-on-surface)" : "var(--m3-on-warn-container)", gap: 10 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <b>{check.problem.title}</b>
            <span className="m3-body">{check.problem.body}</span>
          </div>
          {check.canRemote && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button disabled={check.busy} onClick={check.checkInRemote}>Check in remotely</Button>
              <Button variant="outlined" disabled={check.busy} onClick={() => void check.checkIn()}>Try office check-in</Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ---- Your day: one bar for the whole day, midnight to midnight ----
// Each thing today is a dot on the bar with a short label above it. Labels that would touch
// move up a row (never down onto the hour marks); with no room left, the dot stays unlabelled.

type DayItem = { key: string; iso: string; label: string; tone: "done" | "open" | "info" };

function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  return now;
}

const hhmmIso = (today: string, hhmm: string) => `${today}T${hhmm}:00+05:30`;
const timeOf = (iso: string) => at(iso, { hour: "numeric", minute: "2-digit" });
const dayPct = (iso: string) => Math.min(100, Math.max(0, (istHours(iso) / 24) * 100));
const TICKS: [number, string][] = [[0, "12 am"], [6, "6 am"], [12, "12 pm"], [18, "6 pm"], [24, "12 am"]];
const short = (t: string) => (t.length > 18 ? `${t.slice(0, 17)}…` : t);

function dayItems(days: DaysView, tea: Tea | undefined, snacks: Snacks | undefined, posts: FeedPost[]): DayItem[] {
  const items: DayItem[] = [];
  if (days.me) {
    if (days.me.officeAt) {
      items.push({ key: "in-remote", iso: days.me.at, label: `Remote ${timeOf(days.me.at)}`, tone: "done" });
      items.push({ key: "in", iso: days.me.officeAt, label: `Office ${timeOf(days.me.officeAt)}`, tone: "done" });
    } else {
      items.push({ key: "in", iso: days.me.at, label: `${days.me.mode === "remote" ? "Remote" : "In"} ${timeOf(days.me.at)}`, tone: "done" });
    }
  }
  if (tea?.round) {
    const iso = hhmmIso(days.today, tea.round.at);
    items.push({ key: "tea", iso, label: tea.mine === true ? "Tea · you're in" : tea.mine === false ? "Tea · skipped" : `Tea ${timeOf(iso)}`, tone: tea.mine !== null ? "done" : tea.round.open && days.me ? "open" : "info" });
  }
  if (snacks && snacks.shelf.some((x) => !x.offToday) && (snacks.today.open || snacks.today.ordered)) {
    const iso = hhmmIso(days.today, snacks.today.orderAt);
    const name = (id: string | null | undefined) => snacks.shelf.find((x) => x.id === id)?.name;
    // Once ordered, what you're actually getting: a group deal that fell short means your backup.
    const mine = snacks.today.ordered ? name(snacks.today.result?.item) : name(snacks.today.mine);
    const label = mine ? `Snack: ${short(mine)}` : snacks.today.ordered ? (snacks.today.result ? "No snack today" : "Snack ordered") : `Snack by ${timeOf(iso)}`;
    items.push({ key: "snack", iso, label, tone: mine || snacks.today.ordered ? "done" : snacks.today.open && days.me ? "open" : "info" });
  }
  for (const p of posts) {
    if (p.type === "poll" && !p.closed && p.closesAt && istDate(p.closesAt) === days.today) {
      const voted = p.options.some((o) => o.mine);
      items.push({ key: p.id, iso: p.closesAt, label: voted ? "Poll · voted" : `Poll closes ${timeOf(p.closesAt)}`, tone: voted ? "done" : "open" });
    }
    if (p.type === "event" && !p.cancelled && istDate(p.startsAt) === days.today) {
      items.push({ key: p.id, iso: p.startsAt, label: `${short(p.title)} ${timeOf(p.startsAt)}`, tone: p.mine ? "done" : "info" });
    }
  }
  return items.sort((a, b) => a.iso.localeCompare(b.iso));
}

const DAY_DOT: Record<DayItem["tone"], React.CSSProperties> = {
  done: { background: "var(--m3-primary)" },
  open: { background: "#FFFFFF", border: "3px solid var(--m3-primary)" },
  info: { background: "#FFFFFF", border: "3px solid #9AA0A6" },
};
const CHIP: Record<DayItem["tone"], [string, string]> = { done: ["#CAE6FF", "#001E30"], open: ["#FFF3CC", "#5C4300"], info: ["#EBEEF4", "#41474D"] };
const ROW_H = 26, MAX_ROWS = 3;

function YourDay({ days, tea, snacks, posts }: { days: DaysView; tea?: Tea; snacks?: Snacks; posts: FeedPost[] }) {
  const now = useNow();
  const [width, setWidth] = useState(0);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  const items = dayItems(days, tea, snacks, posts);
  if (items.length === 0 || now === null) return null;
  const nowIso = new Date(now).toISOString();
  const left = items.filter((i) => i.tone === "open").length;

  // Place labels: nearest row first, moving up a row when the one below is taken there.
  const rowsEnd: number[] = [];
  const placed = items.map((i) => {
    const w = i.label.length * 6.6 + 18;
    const x = Math.min(Math.max(0, (dayPct(i.iso) / 100) * width - w / 2), Math.max(0, width - w));
    let row = rowsEnd.findIndex((end) => x >= end + 4);
    if (row === -1 && rowsEnd.length < MAX_ROWS) row = rowsEnd.length;
    if (row === -1) return { ...i, x, row: -1 };
    rowsEnd[row] = x + w;
    return { ...i, x, row };
  });
  const rows = Math.max(1, rowsEnd.length);
  const trackTop = rows * ROW_H + 6;

  return (
    <section aria-label="Your day" className="td-card" style={{ gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <b style={{ fontSize: 14 }}>Your day<span className="m3-small" style={{ fontWeight: 600 }}> · now {timeOf(nowIso)}</span></b>
        <span className="m3-small">{left ? `${left} to do` : "All done"}</span>
      </div>
      <div ref={setBox} role="list" aria-label="Today" style={{ position: "relative", height: trackTop + 34, margin: "0 6px" }}>
        <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: trackTop, height: 4, borderRadius: 2, background: "#E3E8EF" }} />
        <div aria-hidden="true" style={{ position: "absolute", left: 0, top: trackTop, height: 4, borderRadius: 2, background: "#9CCBEA", width: `${dayPct(nowIso)}%` }} />
        {width > 0 && placed.map((i) => (
          <span key={i.key} role="listitem" aria-label={i.label}>
            {i.row >= 0 && <span aria-hidden="true" style={{ position: "absolute", left: i.x, top: (rows - 1 - i.row) * ROW_H, height: 22, padding: "0 8px", borderRadius: 8, display: "inline-flex", alignItems: "center", whiteSpace: "nowrap", fontSize: 12, fontWeight: 700, background: CHIP[i.tone][0], color: CHIP[i.tone][1] }}>{i.label}</span>}
            <span aria-hidden="true" style={{ position: "absolute", top: trackTop - 5, left: `${dayPct(i.iso)}%`, width: 14, height: 14, borderRadius: 7, transform: "translateX(-50%)", boxSizing: "border-box", ...DAY_DOT[i.tone] }} />
          </span>
        ))}
        <span aria-hidden="true" style={{ position: "absolute", top: trackTop - 9, left: `${dayPct(nowIso)}%`, width: 2, height: 22, borderRadius: 1, background: "var(--m3-on-surface)", transform: "translateX(-50%)" }} />
        {TICKS.map(([h, label]) => (
          <span key={h} aria-hidden="true" style={{ position: "absolute", top: trackTop + 14, fontSize: 11, fontWeight: 600, color: "var(--m3-outline)", whiteSpace: "nowrap", ...(h === 0 ? { left: 0 } : h === 24 ? { right: 0 } : { left: `${(h / 24) * 100}%`, transform: "translateX(-50%)" }) }}>{label}</span>
        ))}
      </div>
    </section>
  );
}

// ---- Pinned: Apple Health-style summary cards ----

function PinHead({ href, color, icon, label, when }: { href: string; color: string; icon: ReactNode; label: string; when: string }) {
  return <Link href={href} className="td-pinhd" style={{ color }}>{icon}{label}<span className="td-pinwhen">{when}<Chevron /></span></Link>;
}

const DOT: Record<WeekDay["state"], React.CSSProperties> = {
  done: { background: "var(--m3-tertiary)", color: "#FFFFFF", border: 0 },
  remote: { background: "#D3E5F5", color: "#0C1D29", border: "1.5px solid #6BA2C8" },
  planned: { color: "var(--m3-tertiary)", border: "2px solid var(--m3-tertiary)" },
  leave: { background: "var(--m3-tertiary-container)", color: "var(--m3-on-tertiary-container)", border: 0 },
  off: { color: "var(--m3-outline)", border: "1px solid transparent" },
  empty: { color: "var(--m3-outline)", border: "1.5px dashed var(--m3-outline-variant)" },
};

function OfficeDaysPin({ days }: { days: DaysView }) {
  const plan = usePlanDay();
  const pace = paceVerdict({ done: days.summary.done, planned: plannedCount(days), target: days.summary.target, month: days.month });
  const [head, tail] = pace.short.split(" · ");
  const big = pace.state === "short" ? head.replace(/^Plan /, "").replace(/ more$/, "") : head;
  const unit = pace.state === "short" ? "more to plan this month" : pace.state === "track" ? (tail ? `${tail} ${tail.startsWith("1 ") ? "day" : "days"}` : "this month") : "";
  return (
    <div className="td-pin td-wide">
      <PinHead href="/days" color="var(--m3-tertiary)" icon={<CalendarDays size={16} strokeWidth={2.2} aria-hidden="true" />} label="Office days" when="This week" />
      <span><span className="td-big">{big}</span> <span className="td-unit">{unit}</span></span>
      <div className="td-week" role="group" aria-label={pace.long}>
        {weekStrip(days).map((d) => {
          const row = days.days.find((x) => x.date === d.date);
          const canPlan = !!row && d.date > days.today && row.working && !row.leave;
          const style = { ...DOT[d.state], ...(d.today ? { outline: "2px solid var(--m3-on-surface)", outlineOffset: 2 } : {}) };
          return (
            <span key={d.date} className="td-day" style={{ fontWeight: d.today ? 800 : 500 }}>
              {canPlan
                ? <button type="button" className="td-dot" style={style} aria-pressed={!!row?.planned} aria-label={`${d.label} ${d.day}: ${row?.planned ? "planned, tap to unplan" : "tap to plan"}`} disabled={plan.isPending}
                  onClick={() => plan.mutate({ date: d.date, planned: !row?.planned }, { onError: (e) => toast.error(e.message) })}>{d.day}</button>
                : <span className="td-dot" style={style} aria-label={`${d.label} ${d.day}: ${d.state}`}>{d.day}</span>}
              {d.label}
            </span>
          );
        })}
      </div>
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
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 8 }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: 1 }}>
          <span style={{ display: "flex", flexDirection: "column" }}>
            <span><span className="td-big">{fmt(today)}</span> <span className="td-unit">steps today</span></span>
            {week > 0 && <span className="m3-small">{fmt(week)} this week</span>}
          </span>
          <form onSubmit={submit} style={{ display: "flex", gap: 6 }}>
            <label className="sr-only" htmlFor="td-steps">Add steps from your phone&apos;s counter</label>
            <input id="td-steps" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Add steps"
              style={{ width: 0, flex: "1 1 72px", maxWidth: 110, height: 34, borderRadius: 10, border: "1px solid var(--m3-outline)", padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--m3-surface)" }} />
            <Button type="submit" variant="tonal" disabled={!value || add.isPending} style={{ height: 34, padding: "0 12px", fontSize: 13, background: "var(--m3-success-container)", color: "var(--m3-on-success-container)" }}>Add</Button>
          </form>
        </span>
        <svg role="img" aria-label={`${fmt(today)} of 10,000 steps`} width="60" height="60" viewBox="0 0 44 44" style={{ flex: "none" }}>
          <circle cx="22" cy="22" r="17" fill="none" stroke="#DDF1E4" strokeWidth="7" />
          <circle cx="22" cy="22" r="17" fill="none" stroke="var(--m3-success)" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(pct * 106.8).toFixed(1)} 106.8`} transform="rotate(-90 22 22)" />
        </svg>
      </div>
    </div>
  );
}

const LEAVE_NAME = { cl: "Casual", sl: "Sick", el: "Earned", fl: "Flexible" } as const;
const showLeaveCount = (n: number | null) => (n === null ? "—" : fmt(n));
function LeavePin() {
  const leaveQuery = useLeaveBalances();
  const leave = leaveQuery.data;
  const bal = displayBalances(leave);
  const cl = bal.rows.find((l) => l.type === "cl");
  const rest = bal.rows.filter((l) => l.type !== "cl");
  const asOf = bal.at ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: IST }).format(new Date(bal.at)) : null;
  return (
    <div className="td-pin">
      <PinHead href="/days?tab=leave" color="#8A4A00" icon={<Palmtree size={16} strokeWidth={2.2} aria-hidden="true" />} label="Leave" when={bal.fromZoho && asOf ? `${bal.shortSource} · ${asOf}` : bal.shortSource} />
      {leaveQuery.isError ? (
        <span role="alert" className="m3-small" style={{ color: "var(--m3-error)" }}>Couldn&apos;t load leave balances.</span>
      ) : cl ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span><span className="td-big">{showLeaveCount(cl.remaining)}</span> <span className="td-unit">casual days left</span></span>
          <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{rest.map((l) => <span key={l.type} className="td-tag">{LEAVE_NAME[l.type]} {showLeaveCount(l.remaining)}</span>)}</span>
        </div>
      ) : <span className="m3-small">{leave && !leave.signedIn ? "Sign in with Google to see your balances." : "Balances show here once Zoho has them."}</span>}
      {leave?.applyUrl && <a href={leave.applyUrl} target="_blank" rel="noreferrer" className="m3-btn m3-btn-text" style={{ alignSelf: "flex-start", height: 32, padding: "0 6px", fontSize: 13 }}>Apply in Zoho</a>}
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

// ---- Up next ----

function upNextItems(posts: FeedPost[], today: string, now: number) {
  const announcements = upNextAnnouncements(posts, today, now);
  const polls = posts.filter((p): p is Extract<FeedPost, { type: "poll" }> => p.type === "poll" && !p.closed && !p.options.some((o) => o.mine)).slice(0, 2);
  const events = posts.filter((p): p is Extract<FeedPost, { type: "event" }> => p.type === "event" && !p.cancelled && Date.parse(p.startsAt) > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 2);
  return { announcements, polls, events };
}

function UpNext({ days, tea, posts }: { days: DaysView; tea?: Tea; posts: FeedPost[] }) {
  const rsvp = useRsvp();
  const showTea = teaToShow(tea, !!days.me) && tea && teaCopy(tea);
  const { announcements, polls, events } = upNextItems(posts, days.today, Date.now());
  const copy = showTea && tea ? teaCopy(tea) : null;
  return (
    <Section title="Up next" label="Up next" end={<Link href="/feed" className="m3-btn m3-btn-text">Feed</Link>}>
      <div className="td-card td-list">
        {copy && tea && (
          <div className="td-row" style={{ alignItems: "flex-start" }}>
            <span className="td-when"><b>{copy.at}</b><span className="m3-small">Today</span></span>
            <span className="td-grow" style={{ gap: 8 }}>
              <span style={{ display: "flex", flexDirection: "column" }}><b>{copy.round.open && tea.mine === null ? "Tea round" : copy.title}</b><span className="m3-small">{copy.line}</span></span>
              <TeaActions tea={tea} compact />
            </span>
          </div>
        )}
        {announcements.map((a) => (
          <Link key={a.id} href={boardHref(a.id)} className="td-row">
            <span className="td-when">
              <b>{istDate(a.at) === days.today ? "Today" : at(a.at, { day: "numeric", month: "short" })}</b>
              <span className="m3-small">{a.tag || "Announcement"}</span>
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
          <Link key={p.id} href="/feed" className="td-row">
            <span className="td-when"><b>{p.closesAt ? at(p.closesAt, { weekday: "short" }) : "Open"}</b><span className="m3-small">{p.closesAt ? `closes ${at(p.closesAt, { hour: "numeric", minute: "2-digit" })}` : "poll"}</span></span>
            <span className="td-grow"><b>Poll: {p.question}</b><span className="m3-small">Waiting for your vote</span></span>
            <Chevron />
          </Link>
        ))}
        {events.map((e) => (
          <div key={e.id} className="td-row">
            <span className="td-when"><b>{istDate(e.startsAt) === days.today ? "Today" : at(e.startsAt, { weekday: "short", day: "numeric" })}</b><span className="m3-small">{at(e.startsAt, { hour: "numeric", minute: "2-digit" })}</span></span>
            <Link href={`/feed/events/${e.id}`} className="td-grow"><b>{e.title}</b>{e.location && <span className="m3-small">{e.location}</span>}</Link>
            <Button variant={e.mine ? "tonal" : "filled"} aria-pressed={e.mine} style={{ height: 36, padding: "0 14px", flex: "none" }} disabled={rsvp.isPending}
              onClick={() => rsvp.mutate({ eventId: e.id, going: !e.mine }, { onError: (err) => toast.error(err.message) })}>{e.mine ? "Going" : "I'm in"}</Button>
          </div>
        ))}
        {!copy && !announcements.length && !polls.length && !events.length && (
          <div className="td-row"><span className="td-grow"><b>Nothing coming up</b></span></div>
        )}
      </div>
    </Section>
  );
}

// ---- Who's around: in the office (with Say hi), remote, on leave; and today's snack ----

type AroundTab = "office" | "remote" | "leave";
const AROUND_TABS: [AroundTab, string][] = [["office", "In office"], ["remote", "Remote"], ["leave", "On leave"]];

function AroundList({ tab }: { tab: Exclude<AroundTab, "office"> }) {
  const q = useAround();
  if (q.isPending) return <span className="m3-small">Loading…</span>;
  if (q.isError) return <span className="m3-small">Couldn&apos;t load this. Try again in a moment.</span>;
  const names = q.data[tab];
  if (!names.length) return <span className="m3-small">{tab === "remote" ? "Nobody is working remotely yet." : "Nobody is on leave today."}</span>;
  return (
    <div className="td-people" role="list" aria-label={tab === "remote" ? "Working remotely" : "On leave"}>
      {names.map((p, i) => (
        <span key={`${p.name}-${i}`} className="td-person" role="listitem">
          <Avatar name={p.name} pic={p.pic} size={52} />
          {p.name}
          <span className="m3-small" style={{ fontSize: 12, fontWeight: 500 }}>{tab === "remote" ? "Remote" : "On leave"}</span>
        </span>
      ))}
    </div>
  );
}

function InTheOffice({ days, snacks }: { days: DaysView; snacks?: Snacks }) {
  const [tab, setTab] = useState<AroundTab>("office");
  const turnOn = useSayHiSetting();
  const pick = useSnackWrite<{ id: string; action: "pick" | "unpick" }>("PATCH");
  const [hiFor, setHiFor] = useState<{ email: string; name: string } | null>(null);
  const checkedIn = !!days.me;
  const inOffice = days.me?.mode === "office";
  const { inToday } = days.around;
  const people = inToday.people.length ? inToday.people : inToday.names.map((n) => ({ email: "", ...n, sayHi: false }));
  const sentToday = Object.keys(days.sent).length;
  return (
    <Section title="Who's around" label="Who's around today" end={<Link href="/people" className="m3-btn m3-btn-text">See everyone</Link>}>
      <div className="td-card" style={{ gap: 16 }}>
        <div role="group" aria-label="Show who's" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {AROUND_TABS.map(([id, text]) => (
            <button key={id} type="button" className="m3a-chip" aria-pressed={tab === id} onClick={() => setTab(id)}>{text}</button>
          ))}
        </div>
        {tab !== "office" ? <AroundList tab={tab} /> : people.length ? (
          <div className="td-people">
            {people.map((p, i) => {
              const sent = days.sent[p.email];
              const canWave = days.sayHi && inOffice && p.sayHi;
              return (
                <span key={`${p.email}-${i}`} className="td-person">
                  <Avatar name={p.name} pic={p.pic} size={52} />
                  {p.name}
                  {canWave ? (
                    <button type="button" aria-pressed={!!sent} aria-label={sent ? `${sent} to ${p.name}` : `Wave at ${p.name}`} onClick={() => setHiFor(p)}
                      className={`m3-btn ${sent ? "m3-btn-tonal" : "m3-btn-outlined"}`} style={{ height: 30, padding: "0 10px", fontSize: 12 }}>{sent ?? "Wave"}</button>
                  ) : <span className="m3-small" style={{ fontSize: 12, fontWeight: 500 }}>In today</span>}
                </span>
              );
            })}
          </div>
        ) : <span className="m3-small">Nobody else has checked in yet.</span>}
        {tab === "office" && !days.sayHi && (
          <span className="m3-small">Say hi is off. Turn it on to wave at people and get invites.{" "}
            <button type="button" className="m3-btn m3-btn-text" style={{ height: 30, padding: "0 4px" }} disabled={turnOn.isPending} onClick={() => turnOn.mutate(true, { onError: (e) => toast.error(e.message) })}>Turn on</button>
          </span>
        )}
        {snacks && snacks.shelf.some((x) => !x.offToday) && (
          <>
            <div style={{ height: 1, background: "#E6E9EE" }} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <Link href="/snacks" style={{ fontWeight: 700, fontSize: 15, display: "inline-flex", alignItems: "center" }}>Today&apos;s snack<Chevron /></Link>
              <span className="m3-small">{snacks.today.open ? `Order goes in at ${clock(snacks.today.orderAt)}` : snacks.today.ordered ? "Order placed" : "Picks closed"}</span>
            </div>
            <div className="td-snacks" role="group" aria-label="Pick today's snack">
              {snacks.shelf.filter((s) => !s.offToday).map((s) => {
                const mine = snacks.today.mine === s.id;
                // A group deal needs a backup, chosen on Snacks.
                if (s.min && !mine) return (
                  <Link key={s.id} href="/snacks" className="td-snack" style={{ display: "inline-flex", alignItems: "center" }} aria-label={`${s.name}: group deal, join on Snacks`}>
                    <SnackThumb name={s.name} size={22} radius={11} hideFallback />
                    <span>{s.name} · Join on Snacks ›</span>
                  </Link>
                );
                return (
                  <button key={s.id} type="button" className="td-snack" aria-pressed={mine} disabled={!checkedIn || !snacks.today.open || pick.isPending}
                    style={{ display: "inline-flex", alignItems: "center" }}
                    onClick={() => pick.mutate({ id: s.id, action: mine ? "unpick" : "pick" }, { onError: (e) => toast.error(e.message) })}>
                    <SnackThumb name={s.name} size={22} radius={11} hideFallback />
                    <span>{s.name}</span>
                  </button>
                );
              })}
            </div>
            <span className="m3-small">{!checkedIn ? "Check in to pick. Nobody sees who picked what." : !snacks.today.open ? (snacks.today.ordered ? "Today's order is in." : "Picks are closed for today.") : snacks.today.mine ? `You can switch until ${clock(snacks.today.orderAt)}. Nobody sees who picked what.` : "Pick one. Nobody sees who picked what."}</span>
          </>
        )}
      </div>
      {hiFor && <SayHiSheet person={hiFor} sentToday={sentToday} onClose={() => setHiFor(null)} />}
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

export function HomePage({ firstName, name, isAdmin }: { firstName: string; name: string; isAdmin: boolean }) {
  const days = useDays();
  const tea = useTea().data;
  const snacks = useSnacks().data;
  const feed = useFeed().data;
  const check = useCheckIn();
  const posts = feed?.posts ?? [];
  if (days.isPending || days.isError) {
    return <div className="m3 m3-page m3-today m3-stack"><QueryState error={days.error} onRetry={() => days.refetch()} what="your day" /></div>;
  }
  const d = days.data;
  return (
    <div className="m3 m3-page m3-today m3-stack">
      <Title firstName={firstName} name={name} isAdmin={isAdmin} days={d} check={check} />
      <YourDay days={d} tea={tea} snacks={snacks} posts={posts} />
      {/* Priority order: what's due today (tea, polls, events, today's snack pick), who's in, then the
          shortcuts, then team posts, then Speak up and Help. */}
      <div className="td-two">
        <UpNext days={d} tea={tea} posts={posts} />
        <InTheOffice days={d} snacks={snacks} />
      </div>
      <Section title="Pinned" label="Pinned">
        <div className="td-pins">
          <OfficeDaysPin days={d} />
          <LeavePin />
          <WifiPin />
          <StepsPin />
        </div>
      </Section>
      <FromTheTeam posts={posts} newIds={feed?.newIds ?? []} />
      <div className="td-foot">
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
          <span className="td-grow"><b style={{ fontSize: 16 }}>How inhouse works</b><span className="m3-small">Install guide, office days, leave, tea rounds and privacy</span></span>
          <Chevron />
        </Link>
      </div>
    </div>
  );
}
