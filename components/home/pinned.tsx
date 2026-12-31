"use client";
// Home › Pinned (TodayPhone / TodayDesktop): office days with this week's strip, Office Wi-Fi, 10K steps.
// The Wi-Fi check runs right on the card; at the office it's saved and asks where you're sitting.
import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Sheet } from "@/components/m3/sheet";
import { AddSteps, useAddSteps } from "@/components/steps/add-steps";
import { GOAL } from "@/components/steps/ring";
import { useInstantAction } from "@/lib/actions";
import type { DaysView } from "@/lib/days";
import { readError, send } from "@/lib/fetcher";
import { istDay } from "@/lib/home";
import { plannedCount, weekOtherMonth, weekStrip, type WeekDay } from "@/lib/pace";
import { queryKeys, useDays, useSteps, type MyWifiCheck, type MyWifiReport } from "@/lib/queries";
import { runSpeedCheck } from "@/lib/speedtest";
import { readLastArea, saveLastArea, saveLastCheck, useLastCheck } from "@/lib/wifi-last";
import { WIFI_AREAS, capMeasuredMbps, wifiVerdict } from "@/lib/wifi-rules";

const fmt = (n: number) => n.toLocaleString("en-IN");
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const istClock = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export function Pinned({ days, wide }: { days: DaysView; wide: boolean }) {
  return (
    <section aria-labelledby="hm-pinned" className="hm-sec">
      <div className="hm-sech"><h2 id="hm-pinned">Pinned</h2></div>
      <div className="hm-pins">
        <OfficeDays days={days} />
        <WifiPin days={days} wide={wide} />
        <StepsPin wide={wide} />
      </div>
    </section>
  );
}

// ---- Office days: "4 of 8" done (planned days are named beside it, never added in), this week Mon–Fri, and the pace line ----

function OfficeDays({ days }: { days: DaysView }) {
  // Around the start and end of a month the week has days from another one.
  const other = weekOtherMonth(days.today);
  const more = useDays(other ?? undefined, !!other).data?.days;
  const target = days.summary.target;
  const done = days.summary.done;
  const planned = plannedCount(days);
  const toGo = target ? Math.max(0, target - done - planned) : 0;
  const pace = !target ? "No office days needed this month" : done >= target ? "Done for this month" : planned === 0 ? `Tap a day to plan · ${toGo} to go` : toGo === 0 ? `${planned} planned · on track` : `${planned} planned · plan ${toGo} more`;
  return (
    <div className="hm-card hm-pin-wide hm-office">
      <Link href="/days" className="hm-office-n">
        <span className="hm-pin-label" style={{ color: "var(--m3-tertiary)" }}>Office days</span>
        <span className="hm-big">{done}{target ? <span className="hm-unit"> of {target}</span> : null}</span>
      </Link>
      <span className="hm-office-week">
        <span className="hm-week" role="group" aria-label="This week">
          {weekStrip(days, more).map((w) => <WeekButton key={w.date} w={w} days={days} row={(w.date.startsWith(days.month) ? days.days : more)?.find((d) => d.date === w.date)} />)}
        </span>
        <span className="hm-xs">{pace}</span>
      </span>
    </div>
  );
}

function WeekButton({ w, days, row }: { w: WeekDay; days: DaysView; row?: DaysView["days"][number] }) {
  const onPlan = useInstantAction<{ date: string; planned: boolean }, DaysView>({
    feature: "today", queryKey: queryKeys.days(w.date.startsWith(days.month) ? "current" : w.date.slice(0, 7)), also: [queryKeys.days()],
    request: (v) => ({ url: "/api/days/plan", method: "PATCH", json: { date: v.date, planned: v.planned } }),
    apply: (d, v) => d && { ...d, days: d.days.map((x) => (x.date === v.date ? { ...x, planned: v.planned } : x)) },
    reverse: (v) => ({ date: v.date, planned: !v.planned }),
    message: (v) => `${v.planned ? "Planned" : "Skipping"} ${DAY[new Date(`${v.date}T00:00:00Z`).getUTCDay() - 1] ?? ""} ${Number(v.date.slice(8))}`,
  });
  const free = !!row && w.date > days.today && row.working && !row.leave;
  const label = DAY[new Date(`${w.date}T00:00:00Z`).getUTCDay() - 1]?.[0] ?? "";
  const state = w.today ? "today" : w.state;
  const aria = `${DAY[new Date(`${w.date}T00:00:00Z`).getUTCDay() - 1]} ${w.day}: ${free ? (row?.planned ? "planned, tap to skip" : "tap to plan") : w.today ? "today" : w.state === "empty" ? (row ? "not marked" : "loading") : w.state}`;
  return (
    <button type="button" className="hm-wk" data-state={state} data-planned={row?.planned || undefined} data-free={free || undefined}
      aria-label={aria} aria-pressed={free ? !!row?.planned : undefined} disabled={!free}
      onClick={() => free && onPlan({ date: w.date, planned: !row?.planned })}>
      {label}<br />{w.day}
    </button>
  );
}

// ---- Office Wi-Fi: the last check on this device; Check again runs it here ----

type Saved = { id: string; area: string | null; report: MyWifiReport | null };

function WifiPin({ days, wide }: { days: DaysView; wide: boolean }) {
  const qc = useQueryClient();
  const last = useLastCheck();
  const [testing, setTesting] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [asking, setAsking] = useState(false);
  const slow = last ? wifiVerdict({ down: last.down, up: last.up ?? 0, delayMs: last.delayMs ?? 0 }) === "slow" : false;
  const when = last ? (istDay(last.at) === days.today ? istClock(last.at) : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(last.at))) : "";
  const atOffice = days.me?.mode === "office";

  const run = async () => {
    if (testing) return;
    setTesting(true);
    setSaved(null);
    const out = await runSpeedCheck();
    setTesting(false);
    if ("error" in out) { toast.error(out.error); return; }
    const capped = { down: capMeasuredMbps(out.down), up: out.up == null ? null : capMeasuredMbps(out.up), delayMs: out.delayMs };
    saveLastCheck(capped);
    // Checks are saved only at the office (the server says so too); elsewhere they stay on this device.
    if (!atOffice) return;
    const res = await send("/api/wifi/checks", { method: "POST", json: { downMbps: capped.down, upMbps: capped.up, delayMs: capped.delayMs, area: readLastArea(WIFI_AREAS) } });
    if (!res.ok) { toast.error(await readError(res)); return; }
    const body = (await res.json()) as { check: MyWifiCheck; report: MyWifiReport | null };
    setSaved({ id: body.check.id, area: body.check.area, report: body.report });
    setAsking(true);
    void qc.invalidateQueries({ queryKey: ["wifi"] });
  };

  const pickArea = async (picked: string) => {
    if (!saved) return;
    const before = saved.area, area = before === picked ? null : picked;
    setSaved({ ...saved, area });
    const res = await send("/api/wifi/checks", { method: "PATCH", json: { id: saved.id, area } });
    if (!res.ok) { setSaved((s) => (s ? { ...s, area: before } : s)); toast.error(await readError(res)); return; }
    saveLastArea(area);
    void qc.invalidateQueries({ queryKey: ["wifi"] });
  };

  const number = (
    <>
      <span className="hm-pin-label" style={{ color: "var(--m3-primary)" }}>Office Wi-Fi</span>
      <span className="hm-big hm-num">{testing ? "…" : last ? fmt(Math.round(last.down)) : "–"}<span className="hm-unit"> Mbps</span></span>
      <span className="hm-xs" role="status">
        {testing ? "Testing…" : !last ? "No check yet" : `${slow ? "Slow" : "Good"} · ${when}${slow && saved?.report ? " · reported" : ""}`}
      </span>
    </>
  );

  if (wide) {
    return <Link href="/wifi" className="hm-card hm-pin hm-tile">{number}</Link>;
  }
  return (
    <div className="hm-card hm-pin">
      {number}
      {slow && !testing && last && <Link href="/wifi" className="hm-link" style={{ fontSize: 12 }}>Open Wi-Fi ›</Link>}
      <button type="button" className="hm-btn hm-btn-tonal hm-btn-sm" disabled={testing} onClick={() => void run()}>{testing ? "Testing" : last ? "Check again" : "Check now"}</button>
      <Sheet open={asking} onClose={() => setAsking(false)} label="Where are you sitting?">
        <h2 className="hm-sheet-h">Where are you sitting?</h2>
        <span className="hm-xs" style={{ fontSize: 13, marginTop: -8 }}>Saved with this check, so admins can see which part of the office is slow.</span>
        <div className="hm-chips" role="group" aria-label="Office area">
          {WIFI_AREAS.map((a) => <button key={a} type="button" aria-pressed={saved?.area === a} className="hm-chip hm-chip-strong" onClick={() => void pickArea(a)}>{a}</button>)}
        </div>
        <button type="button" className="hm-btn hm-btn-filled hm-btn-lg" onClick={() => setAsking(false)}>Done</button>
      </Sheet>
    </div>
  );
}

// ---- 10K steps: today's count; Add opens the Steps page's form in a sheet ----

function StepsPin({ wide }: { wide: boolean }) {
  const q = useSteps();
  const add = useAddSteps();
  const [open, setOpen] = useState(false);
  const data = q.data;
  const today = data?.me?.today?.steps ?? 0;
  const streak = data?.me?.streak ?? 0;
  const pct = Math.min(100, (today / GOAL) * 100);
  const digits = String(Math.min(99_999, today)).padStart(5, "0").split("");
  const number = (
    <>
      <span className="hm-pin-label" style={{ color: "var(--m3-success)" }}>10K steps</span>
      <span className="hm-big hm-num" aria-label={`${fmt(today)} steps today`}>
        {wide ? fmt(today) : digits.map((d, i) => (
          <span key={i} className="hm-dg" aria-hidden="true" data-lead={(i < digits.length - String(today).length) || undefined}>
            <span style={{ transform: `translateY(-${Number(d) * 10}%)` }}>0<br />1<br />2<br />3<br />4<br />5<br />6<br />7<br />8<br />9</span>
          </span>
        ))}
      </span>
    </>
  );
  if (wide) {
    return (
      <Link href="/steps" className="hm-card hm-pin hm-tile">
        {number}
        <span className="hm-xs">{streak > 1 ? `🔥 ${streak}-day streak` : today >= GOAL ? "Done for today" : "Today"}</span>
      </Link>
    );
  }
  return (
    <div className="hm-card hm-pin">
      {number}
      <div className="hm-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
      <button type="button" className="hm-btn hm-btn-sm hm-btn-green" disabled={!data?.me} onClick={() => setOpen(true)}>Add</button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Add steps">
        {data?.me && <AddSteps data={data} date={data.today} label="today" onAdd={(v) => { add(v); setOpen(false); }} />}
        <Link href="/steps" className="hm-link" onClick={() => setOpen(false)} style={{ display: "inline-flex", alignItems: "center" }}>Open 10K steps<ChevronRight size={16} aria-hidden="true" /></Link>
      </Sheet>
    </div>
  );
}
