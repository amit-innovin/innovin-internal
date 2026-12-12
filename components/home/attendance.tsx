"use client";
// Today's attendance (board: TodayPhone / TodayDesktop, the header card and the `mark` and `fix` sheets).
// Office or remote, no times. Marking and Change act at once with Undo; office goes through the
// location check in useCheckIn(). "Wrong day?" asks an admin to fix a past day (a held send).
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { showUndoToast } from "@/components/m3/undo-toast";
import { useCheckIn } from "@/components/home/check-in";
import { useHeldSend, useInstantAction } from "@/lib/actions";
import type { DaysView } from "@/lib/days";
import { readError, send } from "@/lib/fetcher";
import { FIX_REASONS } from "@/lib/fix-reasons";
import { queryKeys, useFixableDays } from "@/lib/queries";
import type { FixReason } from "@/lib/types";
import { track } from "@/lib/usage-client";

type Mode = "office" | "remote";
type Coords = { lat: number; lng: number; accuracyM: number };
// One write of today: `was` is what it replaces, so Undo can write it back.
type Mark = { mode: Mode | "none"; was: Mode | "none"; coords?: Coords };
type Fix = { date: string; to: Mode; reason: FixReason };

const KEY = queryKeys.days("current");
const ALL = queryKeys.days();
const where = (m: Mode) => (m === "office" ? "in the office" : "remote");
const withMe = (d: DaysView | undefined, mode: Mode | "none"): DaysView | undefined =>
  d && { ...d, me: mode === "none" ? null : { mode, source: d.me?.source ?? "self" } };
const chipDay = (date: string) =>
  `${new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`))} ${Number(date.slice(8))}`;

export function Attendance({ days }: { days: DaysView }) {
  const check = useCheckIn();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<"mark" | "fix" | null>(null);
  const me = days.me;

  const write = useInstantAction<Mark, DaysView>({
    feature: "today",
    queryKey: KEY,
    invalidate: ALL,
    request: (v) => ({ url: "/api/days", method: "POST", json: { mode: v.mode, ...v.coords } }),
    apply: (d, v) => withMe(d, v.mode),
    reverse: (v) => {
      // Going back is the person's own choice, so automatic check-in stays out of it today.
      check.skipAuto();
      if (v.was !== "office") return { mode: v.was, was: v.mode };
      const coords = check.lastCoords();
      if (coords) return { mode: "office", was: v.mode, coords };
      // No position from this visit: check the location again (useInstantAction only tracks returned reversals).
      track("undo", { feature: "today" });
      void check.checkIn();
      return null;
    },
    message: (v) => (v.mode === "none" ? "Cleared today" : v.was === "none" ? `Marked: ${where(v.mode)} today` : `Changed to ${where(v.mode)} today`),
  });

  // Undo after an office check-in: a quiet write back (no second toast).
  const undoTo = async (mode: Mode | "none") => {
    track("undo", { feature: "today" });
    check.skipAuto();
    await qc.cancelQueries({ queryKey: KEY });
    const before = qc.getQueryData<DaysView>(KEY);
    qc.setQueryData<DaysView>(KEY, (d) => withMe(d, mode));
    const res = await send("/api/days", { method: "POST", json: { mode } });
    if (!res.ok) {
      qc.setQueryData(KEY, before);
      toast.error(await readError(res));
    }
    void qc.invalidateQueries({ queryKey: ALL });
  };

  const office = async (was: Mode | "none") => {
    setSheet(null);
    if (!(await check.checkIn())) return;
    showUndoToast({ text: was === "none" ? "Marked: in the office today" : "Changed to in the office today", onUndo: () => void undoTo(was) });
  };
  const remote = (was: Mode | "none") => {
    setSheet(null);
    if (was === "office") check.skipAuto();
    check.dismiss();
    write({ mode: "remote", was });
  };
  const change = () => (me?.mode === "office" ? remote("office") : void office("remote"));

  const pending = days.pendingFixes.length > 0 && <span className="td-att-pending">Fix requested · waiting for an admin</span>;
  const fixLink = (cls: string) => <button type="button" className={`td-att-fix ${cls}`} onClick={() => setSheet("fix")}>Wrong day? Request a fix</button>;

  return (
    <>
      {me ? (
        <section aria-label="Today's attendance" className="td-card td-att m3-chip-enter">
          <div className="td-att-row">
            <span aria-hidden="true" className="td-att-dot td-phone-flex" style={{ color: me.mode === "office" ? "var(--m3-success)" : "var(--m3-tertiary)" }} />
            <span aria-hidden="true" className="td-att-icon td-desk-flex">{me.mode === "office" ? "🏢" : "🏠"}</span>
            <b className="td-grow td-att-title">{me.mode === "office" ? "In the office today" : "Remote today"}</b>
            {fixLink("td-desk-flex")}
            <Button variant="outlined" className="td-att-change" disabled={check.busy}
              aria-label={me.mode === "office" ? "Change to remote today" : "Change to in the office today"} onClick={change}>
              {check.busy && <LoaderCircle size={16} className="m3-spin" aria-hidden="true" />}Change
            </Button>
          </div>
          {pending}
          {fixLink("td-phone-flex")}
        </section>
      ) : (
        <section aria-label="Today's attendance" className="td-att-col">
          <div className="td-card td-att td-att-none">
            <span aria-hidden="true" className="td-att-icon td-desk-flex">📍</span>
            <span className="td-grow" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <b className="td-phone-flex" style={{ fontSize: 16 }}>Not marked yet</b>
              <b className="td-desk-flex" style={{ fontSize: 17 }}>Mark attendance</b>
              <span className="td-att-sub" role={check.step === "checking" ? "status" : undefined}>
                {check.step === "checking"
                  ? "Checking your office location…"
                  : <><span className="td-phone-flex">Office or remote, one tap.</span><span className="td-desk-flex">Not marked yet today. Where are you working?</span></>}
              </span>
            </span>
            <button type="button" className="m3-btn td-att-on td-phone-flex" disabled={check.busy} onClick={() => setSheet("mark")}>Mark attendance</button>
            <span className="td-desk-flex" style={{ gap: 8 }}>
              <button type="button" className="m3-btn td-att-on" disabled={check.busy} onClick={() => void office("none")}>In the office</button>
              <button type="button" className="m3-btn td-att-off" disabled={check.busy} onClick={() => remote("none")}>Remote</button>
            </span>
          </div>
          {pending}
          {fixLink("")}
        </section>
      )}
      {check.problem && !me && (
        <div role={check.step === "closed" ? "status" : "alert"} className="td-card" style={{ background: check.step === "closed" ? "var(--m3-surface)" : "var(--m3-warn-container)", color: check.step === "closed" ? "var(--m3-on-surface)" : "var(--m3-on-warn-container)", gap: 10 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <b>{check.problem.title}</b>
            <span className="m3-body">{check.problem.body}</span>
          </div>
          {check.canRemote && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button disabled={check.busy} onClick={() => remote("none")}>Working remotely</Button>
              <Button variant="outlined" disabled={check.busy} onClick={() => void office("none")}>Try again</Button>
            </div>
          )}
        </div>
      )}

      <Sheet open={sheet === "mark"} onClose={() => setSheet(null)} label="Where are you working today?">
        <h3 className="td-sheet-h">Where are you working today?</h3>
        <button type="button" className="td-att-option" onClick={() => void office("none")}>
          <span aria-hidden="true" className="m3-icon m3-tone-primary">🏢</span>
          <span className="td-grow"><b style={{ fontSize: 16 }}>In the office</b></span>
        </button>
        <button type="button" className="td-att-option" onClick={() => remote("none")}>
          <span aria-hidden="true" className="m3-icon m3-tone-tertiary">🏠</span>
          <span className="td-grow"><b style={{ fontSize: 16 }}>Working remotely</b><span className="m3-small" style={{ display: "block" }}>Shows you as remote to the team</span></span>
        </button>
      </Sheet>
      <Sheet open={sheet === "fix"} onClose={() => setSheet(null)} label="Request a fix">
        {sheet === "fix" && <FixForm onDone={() => setSheet(null)} />}
      </Sheet>
    </>
  );
}

const ML: Record<Mode, string> = { office: "In the office", remote: "Remote" };

function FixForm({ onDone }: { onDone: () => void }) {
  const fixableQ = useFixableDays();
  const fixable = fixableQ.data?.days;
  const days = [...(fixable ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [reason, setReason] = useState<FixReason | null>(null);
  const day = days.find((d) => d.date === picked) ?? days[0];
  const recorded = day?.recorded ?? null;
  // Preselect the mode that differs from the record.
  const to: Mode = mode ?? (recorded === "office" ? "remote" : "office");
  const ready = !!day && !!reason && to !== recorded;

  const sendFix = useHeldSend<Fix, DaysView>({
    feature: "today",
    key: (v) => `fix:${v.date}`,
    request: (v) => ({ url: "/api/days/fix", method: "POST", json: v }),
    message: () => "Sending to admin…",
    queryKey: KEY,
    invalidate: ALL,
    apply: (d, v) => d && { ...d, pendingFixes: [...d.pendingFixes.filter((f) => f.date !== v.date), { id: `pending:${v.date}`, date: v.date, to: v.to }] },
  });

  if (!fixable) {
    return (
      <>
        <h3 className="td-sheet-h">Request a fix</h3>
        {fixableQ.isError ? (
          <div role="alert" className="td-fix-state">
            <span className="m3-small">Couldn&apos;t load your days</span>
            <Button variant="outlined" onClick={() => void fixableQ.refetch()}>Retry</Button>
          </div>
        ) : <span className="m3-small" aria-busy="true">Loading…</span>}
      </>
    );
  }
  if (!days.length) {
    return (
      <>
        <h3 className="td-sheet-h">Request a fix</h3>
        <span className="m3-small">No past days to fix</span>
      </>
    );
  }

  return (
    <>
      <h3 className="td-sheet-h">Request a fix</h3>
      <span className="m3-small" style={{ fontSize: 13, marginTop: -8 }}>For a past day. An admin checks it; the day changes once they approve.</span>
      <span className="td-fix-lbl">Day</span>
      <div className="td-fix-chips">
        {days.map((d) => (
          <button key={d.date} type="button" className="td-fix-day" aria-pressed={d.date === day?.date}
            onClick={() => { setPicked(d.date); setMode(null); }}>{chipDay(d.date)}</button>
        ))}
      </div>
      {day && <span className="m3-small" style={{ marginTop: -4 }}>Recorded: <b style={{ color: "var(--m3-on-surface)" }}>{recorded ? ML[recorded] : "Not marked"}</b></span>}
      <span className="td-fix-lbl">It should be</span>
      <div className="td-fix-modes">
        {(["office", "remote"] as const).map((m) => (
          <button key={m} type="button" className="td-fix-mode" aria-pressed={to === m} onClick={() => setMode(m)}>
            {m === "office" ? "🏢 " : "🏠 "}{ML[m]}
          </button>
        ))}
      </div>
      <span className="td-fix-lbl">Why</span>
      <div className="td-fix-chips">
        {(Object.keys(FIX_REASONS) as FixReason[]).map((r) => (
          <button key={r} type="button" className="td-fix-why" aria-pressed={reason === r} onClick={() => setReason(r)}>{FIX_REASONS[r]}</button>
        ))}
      </div>
      <Button className="m3-btn-lg" disabled={!ready} onClick={() => {
        if (!ready || !day || !reason) return;
        onDone();
        sendFix({ date: day.date, to, reason });
      }}>Send to admin</Button>
    </>
  );
}
