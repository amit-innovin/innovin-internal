"use client";
// Home's attendance card (TodayPhone / TodayDesktop): not marked → mark it (office runs the location
// check, remote is one tap); marked → office or remote today, Change, and "Wrong day? Request a fix".
// No check-in times on Home or in Admin (owner decisions, 27 and 30 Dec 2026).
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Sheet } from "@/components/m3/sheet";
import { showUndoToast } from "@/components/m3/undo-toast";
import { REASONS, type FixInput } from "@/components/days/day-panel";
import { AskAdmin } from "@/components/home/ask-admin";
import { remoteText, useCheckIn } from "@/components/home/check-in";
import { useHeldSend } from "@/lib/actions";
import type { DaysView } from "@/lib/days";
import { fixTarget, recentFixDays } from "@/lib/home";
import { queryKeys, type FixReason } from "@/lib/queries";

type Day = DaysView["days"][number];
const MODE = { office: "In the office", remote: "Remote" } as const;
const recorded = (d: Day) => (d.mode ? MODE[d.mode] : "Not marked");
const chipDay = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const patchDay = (d: DaysView | undefined, date: string, change: (day: Day) => Day) => d && { ...d, days: d.days.map((x) => (x.date === date ? change(x) : x)) };

export function Attendance({ days, prev, wide }: { days: DaysView; prev?: DaysView; wide: boolean }) {
  const check = useCheckIn();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<"mark" | "fix" | null>(null);
  // Desktop: say what's wrong with location only after they press In the office, not on arrival.
  const [tried, setTried] = useState(false);
  const me = days.me;
  const rows = [...days.days, ...(prev?.days ?? [])];
  const pending = rows.some((d) => d.fix?.status === "pending");
  const today = days.days.find((d) => d.date === days.today);
  const closed = check.step === "closed" || !!today?.closed;

  // Marking closes the sheet once today shows as marked.
  useEffect(() => { if (me && sheet === "mark") setSheet(null); }, [me, sheet]);

  const askFix = useHeldSend<FixInput, DaysView>({
    feature: "today", key: (v) => `fix:${v.date}`, queryKey: queryKeys.days("current"),
    request: (v) => ({ url: "/api/days/fix", method: "POST", json: v }),
    apply: (d, v) => patchDay(d, v.date, (x) => ({ ...x, fix: { id: "local", to: v.to, reason: v.reason, status: "pending", note: "", at: new Date().toISOString() } })),
    message: () => "Sending to admin…",
    onSent: () => void qc.invalidateQueries({ queryKey: queryKeys.days() }),
  });

  const change = () => {
    if (!me) return;
    if (me.mode === "office") {
      check.switchToRemote((dropped) => showUndoToast({ text: remoteText(dropped), onUndo: () => void check.checkIn() }));
    } else {
      void check.checkIn();
    }
  };

  if (!me) {
    const problem = wide && tried && !closed ? check.problem : null;
    const asked = today?.fix?.status === "pending" && !problem && sheet !== "mark";
    return (
      <>
        <section aria-label="Attendance" className="hm-att hm-att-none">
          <span className="hm-att-text">
            <b>{wide ? "Mark attendance" : "Not marked yet"}</b>
            <span>{closed ? "The office is closed today." : check.step === "checking" ? "Checking your office location…" : wide ? "Not marked yet today. Where are you working?" : "Office or remote, one tap."}</span>
          </span>
          {!closed && (wide ? (
            <span className="hm-att-acts">
              <button type="button" className="hm-btn hm-btn-white" disabled={check.busy} onClick={() => { setTried(true); void check.checkIn(); }}>
                {check.step === "checking" && <LoaderCircle size={16} className="m3-spin" aria-hidden="true" />}In the office
              </button>
              <button type="button" className="hm-btn hm-btn-ghost" disabled={check.busy} onClick={check.checkInRemote}>Remote</button>
            </span>
          ) : (
            <button type="button" className="hm-btn hm-btn-white" onClick={() => setSheet("mark")}>Mark attendance</button>
          ))}
        </section>
        {problem && <Problem problem={problem} />}
        {asked && <span role="status" className="hm-pending hm-asked">Asked an admin to mark you in. Waiting for them.</span>}
        {!wide && (
          <Sheet open={sheet === "mark"} onClose={() => setSheet(null)} label="Where are you working today?">
            <h2 className="hm-sheet-h">Where are you working today?</h2>
            {check.problem && <Problem problem={check.problem} />}
            <button type="button" className="hm-choice" disabled={check.busy} onClick={() => void check.checkIn()}>
              <span className="hm-choice-ic" style={{ background: "#CAE6FF" }} aria-hidden="true">🏢</span>
              <span className="hm-grow"><b>In the office</b>{check.step === "checking" && <span className="hm-xs">Checking your office location…</span>}</span>
              {check.step === "checking" && <LoaderCircle size={18} className="m3-spin" aria-hidden="true" />}
            </button>
            <button type="button" className="hm-choice" disabled={check.busy} onClick={check.checkInRemote}>
              <span className="hm-choice-ic" style={{ background: "#EBDCFF" }} aria-hidden="true">🏠</span>
              <span className="hm-grow"><b>Working remotely</b><span className="hm-xs">Shows you as remote to the team</span></span>
            </button>
          </Sheet>
        )}
      </>
    );
  }

  return (
    <section aria-label="Attendance" className="hm-att">
      <div className="hm-att-row">
        <span className="hm-live-dot" data-mode={me.mode} aria-hidden="true" />
        <b className="hm-grow" style={{ fontSize: 16 }}>{me.mode === "office" ? "In the office today" : "Remote today"}</b>
        {wide && <Link href="/days" className="hm-link">Wrong day? Request a fix</Link>}
        <button type="button" className="hm-btn hm-btn-outlined" disabled={check.busy} onClick={change}
          aria-label={me.mode === "office" ? "Change to remote today" : "Change to in the office today"}>
          {check.step === "checking" && <LoaderCircle size={16} className="m3-spin" aria-hidden="true" />}Change
        </button>
      </div>
      {/* Remote → office runs the location check; say why when it can't switch. */}
      {check.problem && me.mode === "remote" && <Problem problem={check.problem} />}
      {pending && <span className="hm-pending">Fix requested · waiting for an admin</span>}
      {!wide && <button type="button" className="hm-link" style={{ alignSelf: "flex-start" }} onClick={() => setSheet("fix")}>Wrong day? Request a fix</button>}
      {!wide && (
        <Sheet open={sheet === "fix"} onClose={() => setSheet(null)} label="Request a fix">
          {sheet === "fix" && <FixForm rows={rows} onSend={(v) => { setSheet(null); askFix(v); }} />}
        </Sheet>
      )}
    </section>
  );
}

function Problem({ problem }: { problem: { title: string; body: string; canAsk: boolean } }) {
  return (
    <div role="alert" className="hm-problem">
      <b>{problem.title}</b>
      <span>{problem.body}</span>
      {problem.canAsk && <AskAdmin className="hm-btn hm-btn-outlined hm-ask" />}
    </div>
  );
}

function FixForm({ rows, onSend }: { rows: Day[]; onSend: (v: FixInput) => void }) {
  const choices = recentFixDays(rows);
  const [date, setDate] = useState(choices[0]?.date ?? "");
  const day = choices.find((d) => d.date === date) ?? null;
  const [to, setTo] = useState<"office" | "remote">(day ? fixTarget(day.mode) : "office");
  const [reason, setReason] = useState<FixReason | null>(null);
  const pick = (d: Day) => { setDate(d.date); setTo(fixTarget(d.mode)); };
  const pendingFix = day?.fix?.status === "pending" ? day.fix : null;
  const ready = !!day && !!reason && to !== day.mode && !pendingFix;
  return (
    <>
      <h2 className="hm-sheet-h">Request a fix</h2>
      <span className="hm-xs" style={{ fontSize: 13, marginTop: -8 }}>For a past day. An admin checks it; the day changes once they approve.</span>
      {!day ? (
        <span className="hm-xs" style={{ fontSize: 13 }}>No recent working days to fix. For older days, ask an admin.</span>
      ) : (
        <>
          <b className="hm-label" id="hm-fix-day">Day</b>
          <div className="hm-chips" role="radiogroup" aria-labelledby="hm-fix-day">
            {choices.map((d) => <button key={d.date} type="button" role="radio" aria-checked={d.date === date} className="hm-chip" onClick={() => pick(d)}>{chipDay(d.date)}</button>)}
          </div>
          <span className="hm-xs">Recorded: <b style={{ color: "var(--m3-on-surface)" }}>{recorded(day)}</b></span>
          {pendingFix ? (
            <span className="hm-pending">Fix requested for this day · waiting for an admin. Withdraw it on Days.</span>
          ) : (
            <>
              <b className="hm-label" id="hm-fix-to">It should be</b>
              <div className="hm-modes" role="radiogroup" aria-labelledby="hm-fix-to">
                {(["office", "remote"] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={to === m} disabled={day.mode === m} className="hm-mode" onClick={() => setTo(m)}>
                    {m === "office" ? "🏢 " : "🏠 "}{MODE[m]}
                  </button>
                ))}
              </div>
              <b className="hm-label" id="hm-fix-why">Why</b>
              <div className="hm-chips" role="radiogroup" aria-labelledby="hm-fix-why">
                {REASONS.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={reason === k} className="hm-chip hm-chip-strong" onClick={() => setReason(k)}>{label}</button>)}
              </div>
              <button type="button" className="hm-btn hm-btn-filled hm-btn-lg" disabled={!ready} onClick={() => { if (ready && reason) onSend({ date: day.date, to, reason }); }}>Send to admin</button>
            </>
          )}
        </>
      )}
    </>
  );
}
