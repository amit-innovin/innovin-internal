"use client";
// Admin › Office › Tea & snack times (board: AdminOffice): five times on a 9 am–7 pm timeline,
// stepped 15 minutes at a time and saved at once with Undo; Extend today's order; and who is
// having tea today. A round (or today's order) that already happened can't be moved today
// (owner decision, 30 Dec 2026): it says to change it tomorrow.
import { useEffect, useState } from "react";
import { Coffee } from "lucide-react";
import { useInstantAction } from "@/lib/actions";
import { ampm, isDefaultTimes, shiftTime, timelineX, timesErrors, untilText } from "@/lib/office";
import { snackTimesKey, useSnacks, useSnackTimes, useTea, type AdminSnackTimes, type Snacks, type SnackTimes } from "@/lib/queries";
import { DEFAULT_SNACK_TIMES, endedToday, extendFloor, istClock, validTimes } from "@/lib/snacks-rules";
import { useNow } from "@/components/snacks/menu";
import { clockIST, Loading } from "./ui";

type Key = keyof SnackTimes;
const ROWS: [Key, string, string, string, "am" | "pm" | "order"][] = [
  ["amAt", "Morning tea round", "Tea is served", "#65587B", "am"],
  ["amClose", "Morning answers close", "Last call for “Having tea?”", "#65587B", "am"],
  ["pmAt", "Afternoon tea round", "Tea and the day’s snacks", "#006493", "pm"],
  ["pmClose", "Afternoon answers close", "Last call for “Having tea?”", "#006493", "pm"],
  ["orderAt", "Snack order goes in", "Picks close; you place the order", "#8A4A00", "order"],
];
const ENDED: Record<"am" | "pm" | "order", string> = {
  am: "The morning round has ended. You can change its time tomorrow.",
  pm: "The afternoon round has ended. You can change its time tomorrow.",
  order: "Today’s order is in. You can change its time tomorrow.",
};

// Today's snack order cut-off: { minutes } / { orderAt } push it back, { clear } goes back to the usual
// time. Instant with Undo; Undo steps back to the time before (or the usual one).
type Extend = { minutes?: number; orderAt?: string; clear?: true; label: string; before: string | null };
export function useExtendOrder() {
  return useInstantAction<Extend, Snacks>({
    feature: "admin_office",
    queryKey: ["snacks"],
    request: ({ minutes, orderAt, clear }) => ({ url: "/api/admin/snack-times", method: "POST", json: clear ? { clear: true } : minutes ? { minutes } : { orderAt } }),
    apply: (d, v) => (d && v.orderAt ? { ...d, today: { ...d.today, orderAt: v.orderAt, open: true } } : d),
    reverse: (v) => ({ ...(v.before ? { orderAt: v.before } : { clear: true as const }), label: "back", before: null }),
    message: (v) => v.label,
    also: [snackTimesKey, ["admin"]],
  });
}
export const EXTEND_STEPS: [number, string][] = [[15, "+15 min"], [30, "+30 min"], [60, "+1 h"]];

export function TeaTimes() {
  const times = useSnackTimes();
  const snacks = useSnacks();
  const tea = useTea();
  const now = useNow(30_000);
  const clock = istClock(now);
  const [draft, setDraft] = useState<SnackTimes | null>(null);
  const [open, setOpen] = useState({ am: false, pm: false });
  const [extAt, setExtAt] = useState("");
  const [extErr, setExtErr] = useState("");
  const extend = useExtendOrder();
  const save = useInstantAction<{ times: SnackTimes; prev: SnackTimes; label: string }, AdminSnackTimes>({
    feature: "admin_office",
    queryKey: snackTimesKey,
    request: (v) => ({ url: "/api/admin/snack-times", method: "PATCH", json: v.times }),
    apply: (d, v) => (d ? { ...d, saved: v.times, today: { ...v.times, orderAt: d.extendedBy && d.today.orderAt > v.times.orderAt ? d.today.orderAt : v.times.orderAt } } : d),
    reverse: (v) => ({ times: v.prev, prev: v.times, label: "back" }),
    message: (v) => v.label,
    also: [["tea"], ["snacks"], ["admin"]],
  });
  // A draft only while it can't be saved; otherwise the steppers show what's saved.
  useEffect(() => { if (draft && times.data && validTimes(draft)) setDraft(null); }, [draft, times.data]);

  if (!times.data) return <Loading what="the times" error={times.error} onRetry={() => times.refetch()} />;
  const saved = times.data.saved;
  const t = draft ?? saved;
  const { bad, messages } = timesErrors(t);
  const today = snacks.data?.today;
  const ordered = !!today?.ordered;
  const ended = endedToday(saved, clock, ordered);
  const valid = messages.length === 0;
  const step = (k: Key, by: number) => {
    const next = { ...t, [k]: shiftTime(t[k], by) };
    if (validTimes(next)) { setDraft(null); void save({ times: next, prev: saved, label: "Saved · applies now" }); }
    else setDraft(next);
  };
  // Reset puts the rows that can still change back to the defaults.
  const reset = (Object.keys(DEFAULT_SNACK_TIMES) as Key[]).reduce((acc, k) => {
    const row = ROWS.find((r) => r[0] === k)!;
    return { ...acc, [k]: ended[row[4]] ? t[k] : DEFAULT_SNACK_TIMES[k] };
  }, {} as SnackTimes);
  const canReset = validTimes(reset) && (Object.keys(reset) as Key[]).some((k) => reset[k] !== t[k]);
  const allEditable = !ended.am && !ended.pm && !ended.order;

  // Extend today's order
  const orderAt = today?.orderAt ?? times.data.today.orderAt;
  const base = saved.orderAt;
  const extended = !!today && today.extendedBy > 0;
  const late = !!today && !ordered && !today.open;
  const left = untilText(orderAt, clock);
  const tag = ordered ? `Ordered${today?.orderedAt ? ` at ${ampm(clockIST(today.orderedAt).padStart(5, "0"))}` : ""}` : late ? `Picks closed at ${ampm(orderAt)}` : `Goes in at ${ampm(orderAt)}${left ? ` · in ${left}` : ""}`;
  const push = (minutes: number) => { setExtErr(""); void extend({ minutes, label: `Cutoff extended · members see the new time`, before: extended ? orderAt : null }); };
  const setAt = () => {
    if (!extAt) return;
    const floor = extendFloor(orderAt, clock, extAt);
    if (floor) { setExtErr(`Pick a time after ${ampm(floor)}.`); return; }
    setExtErr(""); setExtAt("");
    void extend({ orderAt: extAt, label: `Cutoff extended to ${ampm(extAt)} · members see the new time`, before: extended ? orderAt : null });
  };

  const am = times.data.today, rounds = (["am", "pm"] as const).map((r) => {
    const at = r === "am" ? am.amAt : am.pmAt, close = r === "am" ? am.amClose : am.pmClose;
    const names = tea.data?.names?.[r] ?? [], n = tea.data?.counts?.[r] ?? 0;
    return { r, at, n, names, label: `${r === "am" ? "Morning" : "Afternoon"} round at ${ampm(at)}: ${n} having tea`, sub: clock < close ? `Answers close ${ampm(close)}` : clock < at ? `Answers closed · served at ${ampm(at)}` : "Served" };
  });

  return (
    <div className="of-cols of-times">
      <section className="m3a-card of-card" aria-labelledby="of-times-h">
        <div className="of-row of-base">
          <h2 id="of-times-h" className="m3-title of-grow">Times</h2>
          <span className="m3-small">Office time (IST)</span>
          <span className="of-save" data-bad={!valid || undefined} role="status">{valid ? (isDefaultTimes(saved) ? "Defaults" : "Saved ✓") : "Not saved · fix the time below"}</span>
        </div>
        <div className="of-line" aria-hidden="true">
          <span className="of-track" />
          {ROWS.map(([k, , , c]) => (
            <span key={k} className="of-mark" data-low={k.endsWith("Close") || k === "orderAt" || undefined} style={{ left: `${timelineX(t[k])}%`, color: c }}>
              <span>{ampm(t[k]).replace(":00", "")}</span><i style={{ background: c }} />
            </span>
          ))}
          {/* A time outside 9 am–7 pm sits on the end of the line; its own label replaces the end's. */}
          {!ROWS.some(([k]) => timelineX(t[k]) < 8) && <span className="m3-small of-line-a">9 am</span>}
          {!ROWS.some(([k]) => timelineX(t[k]) > 92) && <span className="m3-small of-line-b">7 pm</span>}
        </div>
        {ROWS.map(([k, label, sub, , round], i) => {
          const locked = ended[round];
          return (
            <div key={k} className="of-trow" data-first={i === 0 || undefined}>
              <span className="of-grow"><b id={`of-t-${k}`}>{label}</b><span className="m3-small">{locked ? ENDED[round] : sub}</span></span>
              <button type="button" className="of-stp" aria-label={`${label}: 15 minutes earlier`} disabled={locked} onClick={() => step(k, -15)}>−</button>
              <span className="of-tval" data-bad={bad[k] || undefined} data-locked={locked || undefined} aria-labelledby={`of-t-${k}`} role="status">{ampm(t[k])}</span>
              <button type="button" className="of-stp" aria-label={`${label}: 15 minutes later`} disabled={locked} onClick={() => step(k, 15)}>+</button>
            </div>
          );
        })}
        {messages.map((m) => <span key={m} role="alert" className="m3a-alert">{m}</span>)}
        <div className="of-row of-wrap">
          {canReset && <button type="button" className="m3-btn m3-btn-outlined" onClick={() => { setDraft(null); void save({ times: reset, prev: saved, label: "Back to the default times" }); }}>{allEditable ? "Reset to 11:00 · 4:00 · 3:30" : "Reset the rest to the defaults"}</button>}
          <span className="m3-small">Changes save themselves and apply right away; members see the new times at once.</span>
        </div>
      </section>

      <div className="of-side">
        <section className="m3a-card of-card of-ext" data-late={late || undefined} aria-labelledby="of-ext-h">
          <div className="of-row">
            <h2 id="of-ext-h" className="m3-title of-grow">Extend today’s order</h2>
            <span className="of-tag" data-tone={ordered ? "done" : late ? "late" : "open"}>{tag}</span>
          </div>
          <span className="m3-body">{ordered ? "Today’s order is in. Nothing to extend." : `Today’s snack order goes in at ${ampm(orderAt)}${extended ? ` (extended from ${ampm(base)})` : ""}.${late ? " Extending reopens picks." : ""}`}</span>
          {!ordered && (
            <>
              <div className="of-row of-wrap">
                {EXTEND_STEPS.map(([m, label]) => <button key={m} type="button" className="m3-btn m3-btn-tonal" onClick={() => push(m)}>{label}</button>)}
                <span className="m3-small">or</span>
                <input type="time" className="m3a-field of-time" aria-label="New order time" value={extAt} onChange={(e) => { setExtAt(e.target.value); setExtErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") setAt(); }} />
                <button type="button" className="m3-btn m3-btn-outlined" disabled={!extAt} onClick={setAt}>Set</button>
              </div>
              {extErr && <span role="alert" className="m3a-alert">{extErr}</span>}
              {extended && <button type="button" className="m3-btn m3-btn-text of-start" onClick={() => void extend({ clear: true, label: `Back to ${ampm(base)}`, before: orderAt })}>Back to {ampm(base)}</button>}
            </>
          )}
          <span className="m3-small">Only today’s order moves. Tomorrow goes back to {ampm(base)}.</span>
        </section>

        <section className="m3a-card m3a-flush of-list" aria-labelledby="of-tea-h">
          <h2 id="of-tea-h" className="m3-title">Tea today</h2>
          {tea.isError && <p role="alert" className="m3a-alert of-pad">Couldn’t load today’s tea answers.</p>}
          {!tea.isError && rounds.map(({ r, n, names, label, sub }) => (
            <div key={r} className="of-round">
              <div className="of-row">
                <span className="m3-icon m3-tone-tertiary of-cup" aria-hidden="true"><Coffee size={16} strokeWidth={2} /></span>
                <span className="of-grow"><b>{label}</b><span className="m3-small">{sub}</span></span>
                {n > 0 && <button type="button" className="m3-btn m3-btn-text" aria-expanded={open[r]} aria-controls={`of-names-${r}`} onClick={() => setOpen({ ...open, [r]: !open[r] })}>{open[r] ? "Hide names" : "Show names"}</button>}
              </div>
              {open[r] && n > 0 && <p id={`of-names-${r}`} className="m3-body of-names">{names.join(", ")}</p>}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
