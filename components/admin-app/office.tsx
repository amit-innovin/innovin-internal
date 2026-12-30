"use client";
// Admin › Office: closed days, tea and snack times, and the snack shelf, as three tabs (tab in the URL).
import { useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useEffect, useRef, useState } from "react";
import { CalendarOff, Coffee } from "lucide-react";
import { useAddClosedDay, useClosedDays, useHolidays, useRemoveClosedDay, useSetSnackTimes, useSnackTimes, useTea, type SnackTimes } from "@/lib/queries";
import { SnackShelf } from "./snack-shelf";
import { Loading, PageHead, Tabs, dayLabel, fmtTime, todayIST, useSnack } from "./ui";

type Tab = "closed" | "tea" | "shelf";

export function OfficePage() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const tab: Tab = (["closed", "tea", "shelf"] as const).find((t) => t === params.get("tab")) ?? "closed";
  return (
    <>
      <PageHead title="Office" eyebrow="Admin · Operations" sub="Closed days, tea round timings, and daily snack orders." />
      <Tabs label="Office settings" value={tab} onPick={(t) => replace(t === "closed" ? "/admin/office" : `/admin/office?tab=${t}`, { scroll: false })}
        options={[["closed", "Closed days"], ["tea", "Tea & snack times"], ["shelf", "Snack shelf"]]} />
      {tab === "closed" && <ClosedDays />}
      {tab === "tea" && <TeaTimes />}
      {tab === "shelf" && <SnackShelf />}
    </>
  );
}

function ClosedDays() {
  const list = useClosedDays();
  const add = useAddClosedDay();
  const remove = useRemoveClosedDay();
  const snack = useSnack();
  const today = todayIST();
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const rows = [...(list.data ?? [])].filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = !!date && date < today;
  const dup = !!date && rows.some((d) => d.date === date);
  const cant = !date || past || !reason.trim() || dup || add.isPending;
  const submit = () => add.mutate({ date, reason: reason.trim() }, {
    onSuccess: () => { snack(`${dayLabel(date)} marked closed`); setDate(""); setReason(""); },
    onError: (e) => snack(e.message),
  });
  return (
    <div className="m3a-cols">
      <section aria-labelledby="cd-add-h" className="m3a-half m3a-card">
        <h2 id="cd-add-h" className="m3-title">Add a closed day</h2>
        <div className="m3a-fcol"><label htmlFor="cd-date" className="m3a-lbl">Date</label><input id="cd-date" type="date" className="m3a-field" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="m3a-fcol"><label htmlFor="cd-reason" className="m3a-lbl">Reason</label><input id="cd-reason" className="m3a-field" maxLength={120} placeholder="Building maintenance" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        {past && <p role="alert" className="m3a-alert">Only today or upcoming dates can be marked closed.</p>}
        {dup && <p role="alert" className="m3a-alert">That date is already marked closed.</p>}
        <div><button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={submit}>Mark closed</button></div>
      </section>
      <section aria-labelledby="cd-list-h" className="m3a-half m3a-card m3a-flush" style={{ gap: 0 }}>
        <h2 id="cd-list-h" className="m3-title" style={{ padding: "16px 20px 8px" }}>Upcoming closed days</h2>
        {list.isError ? <p role="alert" className="m3a-alert" style={{ padding: "0 20px 20px" }}>{list.error.message}</p>
          : list.isPending ? <p className="m3-small" style={{ margin: 0, padding: "12px 20px 20px" }}>Loading…</p> : (
          <ul className="m3a-list m3a-topline">
            {rows.map((d) => (
              <li key={d.date} style={{ display: "flex", alignItems: "center", gap: 14, minHeight: 64, padding: "10px 20px", boxSizing: "border-box", flexWrap: "wrap" }}>
                <span aria-hidden="true" style={{ flex: "none", width: 40, height: 40, borderRadius: 20, background: "#E5E8EE", border: "1px dashed #71787E", boxSizing: "border-box", display: "grid", placeItems: "center", fontSize: 14, fontWeight: 600, color: "#41474D" }}>{Number(d.date.slice(8))}</span>
                <div style={{ flex: "1 1 160px", minWidth: 0 }}><div style={{ fontWeight: 600 }}>{dayLabel(d.date)} · {d.reason}</div><div className="m3-small">Added by {d.createdBy.split("@")[0]}</div></div>
                <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Remove ${dayLabel(d.date, { weekday: "long", day: "numeric", month: "long" })}`} disabled={remove.isPending}
                  onClick={() => remove.mutate({ date: d.date }, { onSuccess: () => snack(`${dayLabel(d.date)} removed`), onError: (e) => snack(e.message) })}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {list.data && rows.length === 0 && (
          <div className="m3a-topline" style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 20px", color: "var(--m3-on-surface-variant)" }}>
            <CalendarOff size={18} aria-hidden="true" />
            <p className="m3-body" style={{ margin: 0 }}>No closed days coming up.</p>
          </div>
        )}
      </section>
      <Holidays />
    </div>
  );
}

// The public holidays Days and leave already count, so an admin can spot a missing one.
function Holidays() {
  const q = useHolidays();
  return (
    <section aria-labelledby="hol-h" className="m3a-half m3a-card">
      <h2 id="hol-h" className="m3-title">Holidays</h2>
      {q.isError ? <p role="alert" className="m3a-alert">{q.error.message}</p> : q.isPending ? <p className="m3-small" style={{ margin: 0 }}>Loading…</p> : q.data.map((y) => (
        <div key={y.year} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <b>{y.year}</b>
          {!y.fromZoho && <p role="status" className="m3a-alert" style={{ margin: 0 }}>Zoho People hasn&apos;t sent the {y.year} holidays. Only the days below count; add any others as closed days.</p>}
          {y.days.length ? (
            <ul className="m3-body" style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
              {y.days.map((d) => <li key={d.date}>{dayLabel(d.date)} · {d.name}</li>)}
            </ul>
          ) : <span className="m3-small">No holidays left this year.</span>}
        </div>
      ))}
    </section>
  );
}

const TIME_ROWS: [keyof SnackTimes, string, keyof SnackTimes][] = [["amAt", "Morning tea round", "amClose"], ["pmAt", "Afternoon tea round", "pmClose"]];

function TeaTimes() {
  const saved = useSnackTimes();
  const save = useSetSnackTimes();
  const tea = useTea();
  const snack = useSnack();
  const [draft, setDraft] = useState<SnackTimes | null>(null);
  const lastSaved = useRef<SnackTimes | null>(null);
  const [open, setOpen] = useState<{ am: boolean; pm: boolean }>({ am: false, pm: false });
  useEffect(() => {
    if (!saved.data) return;
    setDraft((cur) => {
      if (!cur || !lastSaved.current) return saved.data;
      const dirty = (Object.keys(cur) as (keyof SnackTimes)[]).some((k) => cur[k] !== lastSaved.current?.[k]);
      return dirty ? cur : saved.data;
    });
    lastSaved.current = saved.data;
  }, [saved.data]);
  if (!saved.data || !draft) return <Loading what="the times" error={saved.error} onRetry={() => saved.refetch()} />;
  const keys = Object.keys(draft) as (keyof SnackTimes)[];
  const changed = keys.some((k) => draft[k] !== saved.data[k]);
  const amBad = !!draft.amAt && !!draft.amClose && draft.amClose >= draft.amAt;
  const pmBad = !!draft.pmAt && !!draft.pmClose && draft.pmClose >= draft.pmAt;
  const amPmBad = !!draft.amAt && !!draft.pmClose && draft.amAt > draft.pmClose;
  const empty = keys.some((k) => !draft[k]);
  const cant = !changed || amBad || pmBad || amPmBad || empty || save.isPending;
  const field = (k: keyof SnackTimes, label: string, id: string, bad?: boolean) => (
    <div className="m3a-fcol" style={{ flex: "1 1 150px" }}><label htmlFor={id} className="m3a-lbl">{label}</label><input id={id} type="time" className="m3a-field" aria-invalid={bad || undefined} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} /></div>
  );
  const rounds = (["am", "pm"] as const).map((r) => ({ r, label: r === "am" ? "Morning round" : "Afternoon round", at: saved.data[r === "am" ? "amAt" : "pmAt"], n: tea.data?.counts?.[r] ?? 0, names: tea.data?.names?.[r] ?? [] }));
  return (
    <div className="m3a-cols">
      <section aria-labelledby="times-h" className="m3a-half m3a-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <h2 id="times-h" className="m3-title">Times</h2>
          <span className="m3-small">Office time (IST)</span>
        </div>
        {TIME_ROWS.map(([at, label, close]) => {
          const bad = at === "amAt" ? amBad : pmBad;
          return (
            <div key={at} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>{field(at, label, `t-${at}`, at === "amAt" ? amPmBad : false)}{field(close, "Answers close", `t-${close}`, bad || (at === "pmAt" ? amPmBad : false))}</div>
              {bad && <p role="alert" className="m3a-alert">Answers must close before the round.</p>}
            </div>
          );
        })}
        {amPmBad && <p role="alert" className="m3a-alert">Morning tea must be before afternoon answers close.</p>}
        <div style={{ maxWidth: 320 }}>{field("orderAt", "Snack order goes in", "t-order")}</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={() => save.mutate(draft, { onSuccess: () => snack("Times saved"), onError: (e) => snack(e.message) })}>Save times</button>
          {changed && <button type="button" className="m3-btn m3-btn-text" onClick={() => setDraft(saved.data)}>Reset</button>}
        </div>
      </section>
      <section aria-labelledby="ttoday-h" className="m3a-half m3a-card m3a-flush" style={{ gap: 0 }}>
        <h2 id="ttoday-h" className="m3-title" style={{ padding: "16px 20px 8px" }}>Today</h2>
        {tea.isError ? <p role="alert" className="m3a-alert" style={{ padding: "0 20px 20px" }}>{tea.error.message}</p> : (
        <ul className="m3a-list m3a-topline">
          {rounds.map(({ r, label, at, n, names }) => (
            <li key={r} style={{ display: "flex", flexDirection: "column", gap: 6, padding: "12px 20px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", minHeight: 40 }}>
                <span aria-hidden="true" className="m3-icon m3-tone-tertiary" style={{ width: 32, height: 32, borderRadius: 16 }}><Coffee size={16} strokeWidth={2} /></span>
                <div style={{ flex: 1, minWidth: 160, fontWeight: 600 }}>{label} at {fmtTime(at)}: {n} having tea</div>
                {n > 0 && <button type="button" className="m3-btn m3-btn-text" aria-expanded={open[r]} aria-controls={`names-${r}`} onClick={() => setOpen({ ...open, [r]: !open[r] })}>{open[r] ? "Hide names" : "Show names"}</button>}
              </div>
              {open[r] && n > 0 && <p id={`names-${r}`} className="m3-body" style={{ margin: 0, color: "var(--m3-on-surface-variant)" }}>{names.join(", ")}</p>}
            </li>
          ))}
        </ul>
        )}
      </section>
    </div>
  );
}
