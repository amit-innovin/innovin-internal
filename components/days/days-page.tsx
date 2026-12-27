"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { QueryState } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useHeldSend, useInstantAction } from "@/lib/actions";
import type { DaysView } from "@/lib/days";
import { weekdayIndex } from "@/lib/office-days";
import { addMonths, PLAN_MONTHS_AHEAD } from "@/lib/plan";
import { queryKeys, useDays, type MyLeaveRequest } from "@/lib/queries";
import { Calendar, tapFor, type Day } from "./calendar";
import { ComingUp } from "./coming-up";
import { DayPanel, type FixInput } from "./day-panel";
import { shortDay } from "./format";
import { LeaveRequests } from "./leave-requests";
import { monthPace, PaceCard } from "./pace";
import { UsualDays } from "./usual-days";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS_BACK = 2;

function useWideScreen() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 1100px)");
    const on = () => setWide(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return wide;
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
const patchDay = (d: DaysView | undefined, date: string, change: (day: Day) => Day) => d && { ...d, days: d.days.map((x) => (x.date === date ? change(x) : x)) };

// Days (boards DaysPhone / DaysDesktop): your month's pace, a calendar to plan future days and
// see how past ones counted, a day panel to ask an admin to fix a past day or mark today, your
// usual days, what's coming up, and leave. The month and the open day live in the URL.
export function DaysPage() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const qc = useQueryClient();
  const wide = useWideScreen();
  const rawMonth = params.get("month");
  const rawDay = params.get("day");
  const month = rawMonth && MONTH.test(rawMonth) ? rawMonth : rawDay && DATE.test(rawDay) ? rawDay.slice(0, 7) : undefined;
  const days = useDays(month);
  const view = days.data;
  const key = queryKeys.days(month ?? "current");
  const thisMonth = view?.today.slice(0, 7);
  // Coming up is always this month and next, whichever month the calendar shows.
  const current = useDays();
  const next = useDays(thisMonth ? addMonths(thisMonth, 1) : undefined);
  const selected = rawDay && DATE.test(rawDay) && view && rawDay.startsWith(view.month) ? rawDay : null;
  const day = selected ? view?.days.find((d) => d.date === selected) ?? null : null;
  const [fixing, setFixing] = useState(false);

  const go = useCallback((m: string, d: string | null = null) => replace(`/days?month=${m}${d ? `&day=${d}` : ""}`, { scroll: false }), [replace]);
  const close = useCallback(() => { setFixing(false); if (view) go(view.month); }, [go, view]);
  const minMonth = thisMonth ? addMonths(thisMonth, -MONTHS_BACK) : "";
  const maxMonth = thisMonth ? addMonths(thisMonth, PLAN_MONTHS_AHEAD) : "";
  const canPrev = !!view && view.month > minMonth;
  const canNext = !!view && view.month < maxMonth;
  const shift = useCallback((by: number) => { if (view) { setFixing(false); go(addMonths(view.month, by)); } }, [go, view]);

  // Plan or skip a future date: saved at once, Undo writes it back (it only affects you).
  const plan = useInstantAction<{ date: string; planned: boolean; onTrack?: boolean }, DaysView>({
    feature: "days", queryKey: key, also: [queryKeys.days()],
    request: (v) => ({ url: "/api/days/plan", method: "PATCH", json: { date: v.date, planned: v.planned } }),
    apply: (d, v) => patchDay(d, v.date, (x) => ({ ...x, planned: v.planned, added: v.planned && !d!.officeDays.includes(weekdayIndex(x.date)) })),
    reverse: (v) => ({ date: v.date, planned: !v.planned }),
    message: (v) => `${v.planned ? "Planned" : "Skipping"} ${shortDay(v.date)}${v.onTrack ? " · on track" : ""}`,
  });
  const usual = useInstantAction<{ next: number[]; before: number[] }, DaysView>({
    feature: "days", queryKey: key, also: [queryKeys.days(), ["account"]],
    request: (v) => ({ url: "/api/days", method: "PATCH", json: { officeDays: v.next } }),
    apply: (d, v) => d && { ...d, officeDays: v.next },
    reverse: (v) => ({ next: v.before, before: v.next }),
    message: (v) => (v.next.length ? `Usual: ${v.next.map((i) => ["Mon", "Tue", "Wed", "Thu", "Fri"][i]).join(", ")}` : "No usual days"),
  });
  // Asking for a fix reaches admins, so it waits 5 s with Undo before it is sent.
  const askFix = useHeldSend<FixInput, DaysView>({
    feature: "days", key: (v) => `fix:${v.date}`, queryKey: key,
    request: (v) => ({ url: "/api/days/fix", method: "POST", json: v }),
    apply: (d, v) => patchDay(d, v.date, (x) => ({ ...x, fix: { id: "local", to: v.to, reason: v.reason, status: "pending", note: "", at: new Date().toISOString() } })),
    message: () => "Sending to admin…",
    onSent: () => void qc.invalidateQueries({ queryKey: queryKeys.days() }),
  });
  const withdraw = useHeldSend<{ id: string; date: string }, DaysView>({
    feature: "days", key: (v) => `fix:${v.date}`, queryKey: key,
    request: (v) => ({ url: "/api/days/fix", method: "DELETE", json: { id: v.id } }),
    apply: (d, v) => patchDay(d, v.date, (x) => ({ ...x, fix: null })),
    message: () => "Fix request withdrawn",
  });
  const cancelLeave = useHeldSend<{ r: MyLeaveRequest; label: string }, MyLeaveRequest[]>({
    feature: "days", key: (v) => `leave:${v.r.id}`, queryKey: ["away", "mine"],
    request: (v) => ({ url: "/api/away", method: "PATCH", json: { id: v.r.id, status: "cancelled" } }),
    apply: (d, v) => d?.map((x) => (x.id === v.r.id ? { ...x, status: "cancelled" as const } : x)),
    message: (v) => `Leave request for ${v.label} cancelled`,
    onSent: () => { for (const k of [queryKeys.days(), ["leave"], ["notifications"]]) void qc.invalidateQueries({ queryKey: k }); },
  });

  const onTap = (d: Day) => {
    if (!view) return;
    const tap = tapFor(view, d);
    if (tap === "plan") {
      const now = !d.planned;
      const before = monthPace(view);
      const after = before.done + before.planned + (now ? 1 : -1);
      const win = !!before.target && now && before.done + before.planned < before.target && after >= before.target;
      plan({ date: d.date, planned: now, onTrack: win });
      return;
    }
    if (tap === "open") { setFixing(false); go(view.month, d.date); }
  };

  // ← → change month; Esc closes the fix form, then the panel (desktop; the phone sheet has its own).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!wide && day) return;
      if (e.key === "ArrowLeft" && canPrev) shift(-1);
      else if (e.key === "ArrowRight" && canNext) shift(1);
      else if (e.key === "Escape" && wide && day) { if (fixing) setFixing(false); else close(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wide, day, fixing, canPrev, canNext, shift, close]);

  const panel = view && day && (
    <DayPanel key={day.date} view={view} day={day} docked={wide} fixing={fixing} setFixing={setFixing} onClose={close}
      onFix={(v) => { setFixing(false); askFix(v); }} onWithdraw={(id) => withdraw({ id, date: day.date })} />
  );

  return (
    <div className="m3 m3-page m3-today dy-page">
      <section className="dy-top">
        <span className="dy-title"><span className="dy-eyebrow">YOUR ATTENDANCE</span><h1>Days</h1></span>
        {view && <PaceCard view={view} />}
      </section>
      {!view ? <QueryState error={days.error} onRetry={() => days.refetch()} what="your days" /> : (
        <div className="dy-two">
          <div className="dy-main">
            <Calendar view={view} selected={selected} canPrev={canPrev} canNext={canNext} onMonth={shift} onToday={() => { setFixing(false); go(view.today.slice(0, 7)); }} onTap={onTap} />
            <div className="dy-pair">
              <UsualDays view={view} onToggle={(nextDays) => usual({ next: nextDays, before: view.officeDays })} />
              <ComingUp views={[current.data, next.data].filter((v): v is DaysView => !!v)} today={view.today} />
            </div>
            <LeaveRequests today={view.today} onCancel={(r, label) => cancelLeave({ r, label })} />
          </div>
          {wide && (
            <aside className="dy-aside" aria-label="Day details">
              {panel || (
                <div className="dy-pick">
                  <b>Pick a day</b>
                  <span className="m3-small">Click a past day to see how it counted or to ask for a fix, today to mark attendance, a future date to plan it.</span>
                </div>
              )}
            </aside>
          )}
        </div>
      )}
      {!wide && <Sheet open={!!day} onClose={close} label={day ? `Day ${day.date}` : "Day"}>{panel}</Sheet>}
    </div>
  );
}
