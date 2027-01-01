"use client";
// Admin › Office › Closed days (board: AdminOffice): a month calendar that fills the form, the
// upcoming closed days, and public holidays not marked closed (from Zoho People). Marking and
// removing are instant with Undo.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useInstantAction } from "@/lib/actions";
import { fetchJSON } from "@/lib/fetcher";
import { addMonths, monthCells } from "@/lib/office";
import { closedDaysKey, holidaysKey, queryKeys, useClosedDays, useHolidays, type ClosedDay, type Holidays } from "@/lib/queries";
import { useAdminActor } from "./shell";
import { dayLabel, Loading, todayIST } from "./ui";

type Mark = { date: string; reason: string; on: boolean };
const HOLIDAY_WINDOW_DAYS = 90;
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function syncedLine(h: Holidays) {
  // "30 Dec, 6:00 am"
  const at = h.fetchedAt ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(h.fetchedAt)).toLowerCase().replace(/^(\d+) (\w)/, (_m, d, c) => `${d} ${c.toUpperCase()}`) : null;
  if (h.state === "not-connected") return "Zoho People isn't connected · showing the company holiday list";
  if (h.state === "ready") return `From Zoho People${at ? ` · synced ${at}` : ""}`;
  if (h.state === "stale") return `From Zoho People${at ? ` · last synced ${at}` : ""} · sync failed`;
  return "Couldn't reach Zoho People · showing the company holiday list";
}

export function ClosedDays() {
  const list = useClosedDays();
  const hols = useHolidays();
  const qc = useQueryClient();
  const actor = useAdminActor();
  const today = todayIST();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const mark = useInstantAction<Mark, ClosedDay[]>({
    feature: "admin_office",
    queryKey: closedDaysKey,
    request: (v) => ({ url: "/api/admin/closed-days", method: v.on ? "POST" : "DELETE", json: v.on ? { date: v.date, reason: v.reason } : { date: v.date } }),
    apply: (d, v) => v.on
      ? [...(d ?? []).filter((x) => x.date !== v.date), { date: v.date, reason: v.reason, createdBy: actor.name || actor.email, createdAt: new Date().toISOString() }]
      : (d ?? []).filter((x) => x.date !== v.date),
    reverse: (v) => ({ ...v, on: !v.on }),
    message: (v) => (v.on ? `${dayLabel(v.date)} marked closed` : `${dayLabel(v.date)} removed · open again`),
    also: [queryKeys.days()],
  });

  if (!list.data) return <Loading what="closed days" error={list.error} onRetry={() => list.refetch()} />;
  const closed = new Map(list.data.map((d) => [d.date, d]));
  const holMap = new Map((hols.data?.holidays ?? []).map((h) => [h.date, h.name]));
  const upcoming = list.data.filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + HOLIDAY_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const openHols = (hols.data?.holidays ?? []).filter((h) => h.date <= horizon && !closed.has(h.date));
  const past = !!date && date < today;
  const dup = !!date && closed.has(date);
  const cant = !date || past || dup || !reason.trim();

  const markClosed = (d: string, r: string) => {
    setFresh(d);
    void mark({ date: d, reason: r, on: true });
  };
  const submit = () => {
    if (cant) return;
    markClosed(date, reason.trim());
    setDate(""); setReason("");
  };
  const pick = (d: string) => {
    setDate(d);
    if (d < today) return;
    setReason(closed.get(d)?.reason ?? holMap.get(d) ?? reason);
  };
  const sync = async () => {
    if (syncing) return;
    setSyncing(true);
    try { qc.setQueryData(holidaysKey, await fetchJSON<Holidays>("/api/admin/holidays?refresh=1")); }
    catch (e) { toast.error((e as Error).message); }
    finally { setSyncing(false); }
  };
  const failed = hols.data && (hols.data.state === "stale" || hols.data.state === "unavailable");
  const [y, m] = month.split("-").map(Number);

  return (
    <div className="of-cols of-closed">
      <section className="m3a-card of-card" aria-labelledby="of-month-h">
        <div className="of-row">
          <h2 id="of-month-h" className="m3-title of-grow" aria-live="polite">{new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 1)))}</h2>
          <button type="button" className="of-stp" aria-label="Previous month" disabled={month <= thisMonth} onClick={() => setMonth(addMonths(month, -1))}>‹</button>
          <button type="button" className="of-stp" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>›</button>
        </div>
        <div className="of-cal" role="group" aria-labelledby="of-month-h">
          {DOW.map((d) => <span key={d} className="of-dow" aria-hidden="true">{d}</span>)}
          {monthCells(month, today).map((c, i) => {
            if (!c) return <span key={`b${i}`} aria-hidden="true" />;
            const cl = closed.get(c.date), hol = holMap.get(c.date);
            const tag = cl ? cl.reason.split(" · ")[0] : hol ?? "";
            const long = dayLabel(c.date, { weekday: "long", day: "numeric", month: "long" });
            return (
              <button key={c.date} type="button" className="of-day" onClick={() => pick(c.date)}
                data-closed={cl ? "" : undefined} data-hol={!cl && hol ? "" : undefined} data-weekend={c.weekend || undefined}
                data-past={c.past || undefined} data-today={c.today || undefined} data-sel={date === c.date || undefined} data-fresh={fresh === c.date || undefined}
                aria-pressed={date === c.date} aria-label={`${long}${cl ? `, closed: ${cl.reason}` : hol ? `, public holiday: ${hol}` : ""}`} title={cl ? `Closed · ${cl.reason}` : hol ? `${hol} (public holiday)` : undefined}>
                <span>{c.day}</span><span className="of-day-tag">{tag}</span>
              </button>
            );
          })}
        </div>
        <div className="of-legend m3-small" aria-hidden="true"><span>▦ Closed</span><span className="of-hol">● Public holiday (Zoho People)</span><span>◯ Today</span><span>Weekends greyed · click a day to fill the form</span></div>
        <div className="of-form">
          <label className="m3a-fcol of-f-date"><span className="m3a-lbl">Date</span><input type="date" className="m3a-field" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="m3a-fcol of-f-reason"><span className="m3a-lbl">Reason</span><input className="m3a-field" maxLength={120} placeholder="Building maintenance" value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} /></label>
          <button type="button" className="m3-btn m3-btn-filled of-f-btn" disabled={cant} onClick={submit}>Mark closed</button>
        </div>
        {(past || dup) && <p role="alert" className="m3a-alert">{past ? "Only today or upcoming dates can be marked closed." : "That date is already marked closed."}</p>}
      </section>

      <div className="of-side">
        <section className="m3a-card m3a-flush of-list" aria-labelledby="of-up-h">
          <h2 id="of-up-h" className="m3-title">Upcoming closed days</h2>
          {upcoming.map((d) => (
            <div key={d.date} className="of-item" data-sel={date === d.date || undefined} data-fresh={fresh === d.date || undefined}>
              <span className="of-num" aria-hidden="true">{Number(d.date.slice(8))}</span>
              <span className="of-grow"><b>{dayLabel(d.date)} · {d.reason}</b><span className="m3-small">Added by {d.createdBy.split("@")[0]}{holMap.has(d.date) ? " · public holiday" : ""}</span></span>
              <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Remove ${dayLabel(d.date, { weekday: "long", day: "numeric", month: "long" })}`}
                onClick={() => { if (date === d.date) setDate(""); void mark({ date: d.date, reason: d.reason, on: false }); }}>Remove</button>
            </div>
          ))}
          {upcoming.length === 0 && <div className="of-item of-empty"><span aria-hidden="true">📅</span><span>No closed days coming up.</span></div>}
        </section>

        <section className="m3a-card of-card of-hols" aria-labelledby="of-hol-h">
          <div className="of-row">
            <h2 id="of-hol-h" className="of-h3 of-grow">Public holidays not marked closed</h2>
            <button type="button" className="m3-btn m3-btn-outlined of-sm" disabled={syncing} onClick={() => void sync()}>{syncing ? "Syncing…" : failed ? "Try again" : "Sync now"}</button>
          </div>
          {hols.data && <span className="m3-small" data-bad={failed || undefined}>{syncing ? "Syncing with Zoho People…" : syncedLine(hols.data)}</span>}
          {hols.isError && <p role="alert" className="m3a-alert">{hols.error.message}</p>}
          {failed && (
            <div role="alert" className="of-warn"><span aria-hidden="true">⚠️</span><span>Couldn&apos;t sync holidays from Zoho People. {hols.data?.state === "stale" ? "Showing the list from the last sync." : "Showing the company's holiday list."} You can still add or remove closed days.</span></div>
          )}
          {openHols.map((h) => (
            <div key={h.date} className="of-hol-row">
              <span className="of-dot" aria-hidden="true" />
              <span className="of-grow"><b>{dayLabel(h.date)}</b> · {h.name}</span>
              <button type="button" className="m3-btn m3-btn-tonal" aria-label={`Mark ${h.name} closed`} onClick={() => markClosed(h.date, h.name)}>Mark closed</button>
            </div>
          ))}
          {hols.data && openHols.length === 0 && <span className="m3-small">Every public holiday in view is already closed.</span>}
          <span className="m3-small">Public holidays come from Zoho People; you decide which are closed days. Members see closed days on Days and Today.</span>
        </section>
      </div>
    </div>
  );
}
