"use client";
// Office Wi-Fi (canvas: WifiDesktop, WifiPhone). Run the check; under 30 Mbps at the office it
// reports itself. Reports carry your name so admins can follow up (owner decision, Dec 2026), and
// "Your reports" shows how far each one has got: New → Acknowledged → Fixed.
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LoaderCircle, MapPin } from "lucide-react";
import { toast } from "sonner";
import { useCheckIn } from "@/components/home/check-in";
import { Avatar, Button } from "@/components/m3";
import { useMyPic } from "@/components/m3/my-pic";
import { Sheet } from "@/components/m3/sheet";
import { useHeldSend } from "@/lib/actions";
import { readError, send } from "@/lib/fetcher";
import { useAccount, useDays, useMyWifi, useWifiChecks, type AreaToday, type MyWifiCheck, type MyWifiReport } from "@/lib/queries";
import type { WifiReply } from "@/lib/types";
import { measureDownload } from "@/lib/speedtest";
import { isSlowCheck } from "@/lib/wifi-checks";
import { readLastArea, saveLastArea, saveLastCheck, useLastCheck } from "@/lib/wifi-last";
import {
  WIFI_AREAS, WIFI_FOLLOW_UP_MAX, WIFI_ISSUES, WIFI_MAX_DELAY_MS, WIFI_MAX_NOTE, WIFI_REPLY_LABEL, WIFI_SLOW_DOWN_MBPS, WIFI_STATUS_LABEL,
  canReplyWifi, capMeasuredMbps, validateWifiReportInput, wifiVerdict,
} from "@/lib/wifi-rules";

const MIN_MS = 8000;
const MINE = ["wifi", "mine"] as const;
type Phase = "idle" | "down" | "up" | "delay" | "done" | "error";
type Result = { down: number; up: number | null; delayMs: number | null };
// The check, saved at the office: it may have filed a report (or added to one from the last 30 min).
type Saved = { status: "idle" } | { status: "sending" } | { status: "sent"; id: string; area: string | null; report: MyWifiReport | null; repeat: boolean } | { status: "error"; message: string };
type Reply = { r: MyWifiReport; reply: WifiReply; note: string };
type Draft = { area: string | null; issue: string | null; note: string; withResult: boolean };

async function measureUpload(): Promise<number> {
  const payload = new Uint8Array(1_500_000);
  const start = performance.now();
  const res = await fetch("/api/wifi/upload", { method: "POST", body: payload, headers: { "Content-Type": "application/octet-stream" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error("upload failed");
  const seconds = (performance.now() - start) / 1000;
  return Math.round(((payload.length * 8) / seconds / 1_000_000) * 10) / 10;
}

async function measureDelay(): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const res = await fetch(`/api/wifi/ping?${i}-${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error("ping failed");
    times.push(performance.now() - start);
  }
  return Math.round(times.sort((a, b) => a - b)[2]);
}

const fmt = (n: number | null) => (n == null ? "—" : n < 10 ? n.toFixed(1) : String(Math.round(n)));
// "Today, 4:10 pm" or "Wed 9 Dec, 4:10 pm" in office time.
function when(iso: string | null) {
  if (!iso) return "Not yet";
  const tz = "Asia/Kolkata", d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: tz });
  const time = d.toLocaleTimeString("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?(AM|PM)$/i, (m) => ` ${m.trim().toLowerCase()}`);
  if (day(d) === day(new Date())) return `Today, ${time}`;
  return `${d.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

// "While you wait: catch the packets." Just for fun; the test runs either way.
function Packets({ onCatch, caught }: { onCatch: () => void; caught: number }) {
  const [pos, setPos] = useState({ x: 40, y: 40 });
  useEffect(() => {
    const t = setInterval(() => setPos({ x: 8 + Math.round(Math.random() * 78), y: 10 + Math.round(Math.random() * 62) }), 800);
    return () => clearInterval(t);
  }, []);
  return (
    <section className="m3-card wf-card wf-rise" aria-label="Catch the packets">
      <div className="wf-between"><span className="m3-small wf-strong">While you wait: catch the packets</span><b className="wf-caught" aria-live="polite">{caught} caught</b></div>
      <div className="wf-game">
        <button type="button" aria-label="Catch the packet" onClick={onCatch} className="wf-packet" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>01</button>
      </div>
      <span className="m3-small">Just for fun, the test runs either way</span>
    </section>
  );
}

function Chips({ label, options, value, onPick, invalid }: { label: string; options: readonly string[]; value: string | null; onPick: (v: string) => void; invalid?: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + options.length) % options.length;
    onPick(options[n]);
    refs.current[n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} aria-invalid={invalid || undefined} className="wf-chips">
      {options.map((o, i) => (
        <button key={o} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={value === o}
          tabIndex={value === o || (value === null && i === 0) ? 0 : -1} className={`wf-chip${value === o ? " on" : ""}`} onClick={() => onPick(o)} onKeyDown={(e) => onKey(e, i)}>{o}</button>
      ))}
    </div>
  );
}

// Who the report goes out as. Read-only: admins see it came from you.
function Sender({ name }: { name: string }) {
  const pic = useMyPic();
  return (
    <div className="wf-sender">
      <span className="m3-small wf-strong">Sender</span>
      <span className="wf-sender-who"><Avatar name={name} pic={pic} size={28} /><b>{name}</b></span>
    </div>
  );
}

function Gauge({ phase, result }: { phase: Phase; result: Result | null }) {
  const running = phase === "down" || phase === "up" || phase === "delay";
  const slow = !!result && phase === "done" && wifiVerdict({ down: result.down, up: result.up ?? 0, delayMs: result.delayMs ?? 0 }) === "slow";
  const value = phase === "done" && result ? result.down : null;
  const deg = value == null ? 0 : Math.min(180, (value / 120) * 180);
  return (
    <div className="wf-gauge" aria-hidden="true">
      <div className={`wf-arc${running ? " wf-arc-run" : ""}`} style={{ background: running ? undefined : `conic-gradient(from 270deg, ${slow ? "#E7A33E" : "var(--m3-primary)"} ${deg}deg, #E3E7EE 0 180deg, transparent 0)` }} />
      <div className="wf-hole" />
      <div className="wf-read">
        <span className="wf-big">{running ? "…" : value == null ? "—" : fmt(value)}</span>
        <span className="m3-small wf-strong">{phase === "up" ? "Mbps upload" : phase === "delay" ? "ms delay" : "Mbps download"}</span>
      </div>
    </div>
  );
}

const STEPS: [Phase, string][] = [["down", "Download"], ["up", "Upload"], ["delay", "Delay"]];
function Steps({ phase }: { phase: Phase }) {
  const at = STEPS.findIndex(([p]) => p === phase);
  return (
    <div className="wf-steps" aria-hidden="true">
      {STEPS.map(([p, label], i) => {
        const done = phase === "done" || (at >= 0 && i < at), now = at === i;
        return <span key={p} className={`wf-step${done ? " done" : now ? " now" : ""}`}><i />{label}</span>;
      })}
    </div>
  );
}

// Your answer is wanted once an admin follows up or marks the report fixed, until you've answered since.
const wantsReply = (r: MyWifiReport) => {
  if (r.id === "pending" || !canReplyWifi(r) || !(r.followUp || r.status === "fixed")) return false;
  const latest = [r.followUpAt, r.status === "fixed" ? r.fixedAt : null].filter(Boolean).sort().pop() ?? "";
  return !r.replyAt || r.replyAt < latest;
};

function MyReport({ r, fresh, onReply }: { r: MyWifiReport; fresh: boolean; onReply: (v: Reply) => void }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const status = r.status ?? "new";
  const order = { new: 0, ack: 1, fixed: 2 }[status];
  const reopened = status === "new" && !!r.reopenedAt;
  const steps: [string, string | null][] = [[reopened ? "Reopened" : "New", reopened ? r.reopenedAt : r.createdAt], ["Acknowledged", reopened ? null : r.ackAt], ["Fixed", reopened ? null : r.fixedAt]];
  const answer = (reply: WifiReply) => { onReply({ r, reply, note: note.trim() }); setNote(""); setNoteOpen(false); };
  return (
    <li className={`wf-report${fresh ? " wf-rise" : ""}`}>
      <div className="wf-report-head">
        <span className="wf-report-title"><b>{r.issue ?? "Wi-Fi problem"} · {r.area ?? "No area given"}</b><span className="m3-small">{when(r.createdAt)}</span></span>
        <span className={`wf-pill wf-pill-${status}`}>{WIFI_STATUS_LABEL[status]}</span>
      </div>
      <ol className={`wf-track wf-track-${status}`} aria-label="Progress">
        {steps.map(([label, at], i) => (
          <li key={i} className={i <= order ? "on" : ""} aria-current={i === order ? "step" : undefined}>
            <span className="wf-dot" aria-hidden="true" /><b>{label}</b><span className="m3-small">{i <= order ? when(at) : "Not yet"}</span>
          </li>
        ))}
      </ol>
      {status === "fixed" && (
        <div className="wf-fixed"><b>Fixed</b><span>{r.fixNote ? `${r.fixNote} ` : ""}<span className="wf-by">· {r.fixedBy ?? "An admin"}</span></span></div>
      )}
      {r.followUp && (
        <div className="wf-follow"><b>{r.followUpBy ?? "An admin"}</b><span>{r.followUp}</span><span className="m3-small">{when(r.followUpAt)}</span></div>
      )}
      {r.reply && r.replyAt && (
        <div className="wf-answer"><b>You: {WIFI_REPLY_LABEL[r.reply]}</b>{r.replyNote && <span>{r.replyNote}</span>}<span className="m3-small">{when(r.replyAt)}</span></div>
      )}
      {wantsReply(r) && (
        <div className="wf-reply" role="group" aria-label="Your answer">
          <span className="m3-small wf-strong">{status === "fixed" ? "Is it better now?" : "Your answer"}</span>
          {noteOpen && (
            <label className="wf-note">
              <span className="vh">A note for the admins</span>
              <textarea rows={2} maxLength={WIFI_FOLLOW_UP_MAX} placeholder="A note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
          <div className="wf-reply-acts">
            <Button variant="tonal" onClick={() => answer("still")}>{WIFI_REPLY_LABEL.still}</Button>
            <Button variant="tonal" onClick={() => answer("better")}>{WIFI_REPLY_LABEL.better}</Button>
            {!noteOpen && <Button variant="text" onClick={() => setNoteOpen(true)}>Add a note</Button>}
          </div>
        </div>
      )}
    </li>
  );
}

// Office Wi-Fi today, from everyone's checks at the office: per area, never who.
function OfficeToday({ areas, error, onRetry }: { areas: AreaToday[] | undefined; error: boolean; onRetry: () => void }) {
  return (
    <section className="m3-card wf-card" aria-labelledby="wf-office">
      <div className="wf-between"><h2 id="wf-office" className="m3-title wf-h2">Office Wi-Fi today</h2><span className="m3-small">From everyone’s checks</span></div>
      {error ? (
        <span role="alert" className="m3-small">Couldn’t load today’s numbers. <button type="button" className="wf-link" onClick={onRetry}>Try again</button></span>
      ) : !areas ? <span className="m3-small">Loading…</span> : (
        <ul className="wf-office">
          {areas.map((a) => {
            const tone = a.median == null ? "none" : a.median < WIFI_SLOW_DOWN_MBPS ? "slow" : "good";
            const v = a.median == null ? "No checks" : tone === "slow" ? `Slow · ${fmt(a.median)} Mbps` : `${fmt(a.median)} Mbps`;
            return (
              <li key={a.area} className={`wf-office-row wf-${tone}`}>
                <span className="wf-office-area">{a.area}</span>
                <span className="wf-office-bar" aria-hidden="true"><span style={{ width: `${a.median == null ? 0 : Math.min(100, a.median)}%` }} /></span>
                <span className="wf-office-v">{v}</span>
              </li>
            );
          })}
        </ul>
      )}
      <span className="m3-small">Checks at the office are saved with your name, so admins can follow up.</span>
    </section>
  );
}

const dayShort = (iso: string) => {
  const tz = "Asia/Kolkata", d = new Date(iso);
  return d.toLocaleDateString("en-CA", { timeZone: tz }) === new Date().toLocaleDateString("en-CA", { timeZone: tz }) ? "Today" : d.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short" });
};

// Your last 8 checks at the office, oldest on the left.
function YourChecks({ checks, error, onRetry }: { checks: MyWifiCheck[] | undefined; error: boolean; onRetry: () => void }) {
  const list = [...(checks ?? [])].reverse();
  const slow = list.filter(isSlowCheck).length;
  return (
    <section className="m3-card wf-card" aria-labelledby="wf-checks">
      <div className="wf-between"><h2 id="wf-checks" className="m3-title wf-h2">Your checks</h2><span className="m3-small">Saved to your account</span></div>
      {error ? (
        <span role="alert" className="m3-small">Couldn’t load your checks. <button type="button" className="wf-link" onClick={onRetry}>Try again</button></span>
      ) : !checks ? <span className="m3-small">Loading…</span> : list.length === 0 ? (
        <span className="m3-small">Run a check at the office and it shows here.</span>
      ) : (
        <>
          <ul className="wf-hist">
            {list.map((c) => {
              const bad = isSlowCheck(c);
              const label = `${fmt(c.downMbps)} Mbps · ${when(c.createdAt)}${c.area ? ` · ${c.area}` : ""}`;
              return (
                <li key={c.id} className="wf-hist-bar" title={label} aria-label={label}>
                  <span className={bad ? "slow" : ""} style={{ height: `${Math.max(6, (Math.min(100, c.downMbps) / 100) * 56)}px` }} />
                  <span className="wf-hist-d" aria-hidden="true">{dayShort(c.createdAt)}</span>
                </li>
              );
            })}
          </ul>
          <span className="m3-small">Last {list.length} {list.length === 1 ? "check" : "checks"} · {slow} slow</span>
        </>
      )}
    </section>
  );
}

function ReportSheet({ open, draft, name, inOffice, busy, onVerify, onClose, onSend }: {
  open: boolean; draft: Draft; name: string; inOffice: boolean; busy: boolean;
  onVerify: () => void; onClose: () => void; onSend: (d: Draft) => void;
}) {
  const [d, setD] = useState(draft);
  const [tried, setTried] = useState(false);
  const [seen, setSeen] = useState(draft);
  if (seen !== draft) { setSeen(draft); setD(draft); setTried(false); }
  const check = validateWifiReportInput({ area: d.area, issue: d.issue, note: d.note, requireIssue: true });
  const errors = check.ok ? {} : check.errors;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (check.ok) onSend({ ...d, note: check.note });
  };
  return (
    <Sheet open={open} onClose={onClose} label="Report a Wi-Fi problem">
      <h2 className="m3-title wf-sheet-title">Report a Wi-Fi problem</h2>
      {!inOffice ? (
        <div className="wf-stack">
          <p className="m3-body" style={{ margin: 0 }}>Reports are for the office Wi-Fi. Check in at the office first.</p>
          <Button disabled={busy} onClick={onVerify}>{busy ? <LoaderCircle size={16} className="m3-spin" aria-hidden="true" /> : <MapPin size={16} aria-hidden="true" />}Verify office location</Button>
        </div>
      ) : (
        <form className="wf-stack" noValidate onSubmit={submit}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }}>
          <Sender name={name} />
          <span className="m3-small wf-strong" id="wf-where">Where are you?</span>
          <Chips label="Where are you?" options={WIFI_AREAS} value={d.area} invalid={tried && !!errors.area} onPick={(area) => setD({ ...d, area })} />
          {tried && errors.area && <span role="alert" className="m3-small wf-err">{errors.area}</span>}
          <span className="m3-small wf-strong">What’s happening?</span>
          <Chips label="What’s happening?" options={WIFI_ISSUES} value={d.issue} invalid={tried && !!errors.issue} onPick={(issue) => setD({ ...d, issue })} />
          {tried && errors.issue && <span role="alert" className="m3-small wf-err">{errors.issue}</span>}
          <label className="wf-note">
            <span className="vh">A note</span>
            <textarea rows={3} maxLength={WIFI_MAX_NOTE} placeholder="A note (optional)" value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} aria-invalid={tried && !!errors.note || undefined} />
          </label>
          {tried && errors.note && <span role="alert" className="m3-small wf-err">{errors.note}</span>}
          <div className="wf-actions">
            <Button variant="text" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!d.area || !d.issue}>Send report</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

export function WifiPage() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const client = useQueryClient();
  const days = useDays();
  const check = useCheckIn();
  const account = useAccount();
  const mine = useMyWifi();
  const checks = useWifiChecks();
  const last = useLastCheck();
  const inOffice = days.data?.me?.mode === "office";
  const name = account.data?.name ?? "You";

  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [caught, setCaught] = useState(0);
  const [saved, setSaved] = useState<Saved>({ status: "idle" });
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState<Draft>({ area: null, issue: null, note: "", withResult: false });
  const [fresh, setFresh] = useState<string | null>(null);
  const runId = useRef(0);
  const mounted = useRef(true);
  const started = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; runId.current += 1; }; }, []);

  const verdict = result ? wifiVerdict({ down: result.down, up: result.up ?? 0, delayMs: result.delayMs ?? 0 }) : null;
  const reported = saved.status === "sent" ? saved.report : null;

  const run = async () => {
    const id = ++runId.current;
    const alive = () => mounted.current && runId.current === id;
    setError(""); setCaught(0); setResult(null); setSaved({ status: "idle" }); setPhase("down");
    const begin = performance.now();
    const down = await measureDownload();
    if (!alive()) return;
    if (!("mbps" in down)) { setError(down.error); setPhase("error"); return; }
    setPhase("up");
    const up = await measureUpload().catch(() => null);
    if (!alive()) return;
    setPhase("delay");
    const delayMs = await measureDelay().catch(() => null);
    const wait = MIN_MS - (performance.now() - begin);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (!alive()) return;
    if (up === null && delayMs === null) { setError("Couldn't measure upload or delay. Check your connection and try again."); setPhase("error"); return; }
    const measured = { down: down.mbps, up, delayMs };
    setResult(measured);
    saveLastCheck({ ...measured, down: capMeasuredMbps(measured.down) });
    setPhase("done");
  };

  // At the office, every check is saved with your name and your last area. Under 30 Mbps it also
  // files a report, or adds to the one you sent in the last 30 minutes.
  useEffect(() => {
    if (phase !== "done" || !result || !inOffice || saved.status !== "idle") return;
    const id = runId.current;
    setSaved({ status: "sending" });
    void (async () => {
      const res = await send("/api/wifi/checks", { method: "POST", json: {
        downMbps: capMeasuredMbps(result.down), upMbps: result.up == null ? null : capMeasuredMbps(result.up), delayMs: result.delayMs, area: readLastArea(WIFI_AREAS),
      } });
      if (!mounted.current || runId.current !== id) return;
      if (!res.ok) { setSaved({ status: "error", message: await readError(res) }); return; }
      const out = (await res.json()) as { check: MyWifiCheck; report: MyWifiReport | null; repeat: boolean };
      setSaved({ status: "sent", id: out.check.id, area: out.check.area, report: out.report, repeat: out.repeat });
      if (out.report && !out.repeat) setFresh(out.report.id);
      void client.invalidateQueries({ queryKey: ["wifi"] });
    })();
  }, [phase, result, inOffice, saved.status, client]);

  useEffect(() => {
    if (params.get("check") === "1" && !started.current) {
      started.current = true;
      replace("/wifi", { scroll: false });
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // Tap an area to say where you're sitting; tap it again to clear it.
  const pickArea = async (picked: string) => {
    if (saved.status !== "sent") return;
    const before = saved.area, area = before === picked ? null : picked;
    setSaved({ ...saved, area });
    const res = await send("/api/wifi/checks", { method: "PATCH", json: { id: saved.id, area } });
    if (!res.ok) { setSaved((s) => (s.status === "sent" ? { ...s, area: before } : s)); toast.error(await readError(res)); return; }
    saveLastArea(area);
    toast(area ? `Added “${area}”` : "Area cleared");
    void client.invalidateQueries({ queryKey: ["wifi"] });
  };

  const sendReply = useHeldSend<Reply, MyWifiReport[]>({
    feature: "wifi",
    key: (v) => `wifi:reply:${v.r.id}`,
    queryKey: MINE,
    message: (v) => (v.reply === "better" ? "Telling them it’s better now" : v.r.status === "fixed" ? "Telling them it’s still slow · reopening it" : "Telling them it’s still slow"),
    request: (v) => ({ url: "/api/wifi", method: "PATCH", json: { id: v.r.id, reply: v.reply, ...(v.note ? { note: v.note } : {}) } }),
    apply: (data, v) => data?.map((x) => {
      if (x.id !== v.r.id) return x;
      const at = new Date().toISOString();
      return { ...x, reply: v.reply, replyNote: v.note || null, replyAt: at, ...(v.reply === "still" && x.status === "fixed" ? { status: "new" as const, reopenedAt: at } : {}) };
    }),
  });

  const sendReport = useHeldSend<Draft & { result: Result | null }, MyWifiReport[]>({
    feature: "wifi",
    key: () => "wifi:report",
    queryKey: MINE,
    message: (v) => `Reporting “${v.issue}” in ${v.area}`,
    request: (v) => ({
      url: "/api/wifi", method: "POST",
      json: {
        quality: v.result && wifiVerdict({ down: v.result.down, up: v.result.up ?? 0, delayMs: v.result.delayMs ?? 0 }) === "good" ? "good" : "poor",
        ...(v.result ? { downMbps: capMeasuredMbps(v.result.down), upMbps: v.result.up == null ? null : capMeasuredMbps(v.result.up), delayMs: v.result.delayMs } : {}),
        area: v.area, issue: v.issue, note: v.note,
      },
    }),
    apply: (data, v) => [{
      id: "pending", quality: "poor", issue: v.issue, area: v.area, note: v.note, downMbps: v.result?.down ?? null, upMbps: v.result?.up ?? null, delayMs: v.result?.delayMs ?? null,
      createdAt: new Date().toISOString(), status: "new", ackAt: null, ackBy: null, fixedAt: null, fixedBy: null, fixNote: null, followUp: null, followUpAt: null, followUpBy: null,
      reply: null, replyNote: null, replyAt: null, reopenedAt: null,
    }, ...(data ?? [])],
    onUndo: (v) => { setDraft({ area: v.area, issue: v.issue, note: v.note, withResult: v.withResult }); setSheet(true); },
  });

  const openReport = (withResult: boolean, issue: string | null = null) => {
    setDraft({ area: saved.status === "sent" ? saved.area : readLastArea(WIFI_AREAS), issue, note: "", withResult });
    setSheet(true);
  };

  const running = phase === "down" || phase === "up" || phase === "delay";
  const reports = mine.data ?? [];
  const phaseText = phase === "idle" ? (last ? `Last check ${fmt(last.down)} Mbps at ${when(last.at).replace(/^Today, /, "")} · ${wifiVerdict({ down: last.down, up: last.up ?? 0, delayMs: last.delayMs ?? 0 }) === "slow" ? "Slow" : "Good"}` : "About 8 seconds")
    : phase === "down" ? "Testing download…" : phase === "up" ? "Testing upload…" : phase === "delay" ? "Testing delay…"
      : phase === "error" ? "The check didn’t finish" : verdict === "slow" ? "Slow for video calls" : "Good";

  return (
    <div className="m3 m3-page wf-page">
      <header className="wf-head">
        <Link href="/browse" className="m3-btn m3-btn-text m3-back wf-back" aria-label="Back to browse"><ArrowLeft size={22} aria-hidden="true" /></Link>
        <span><span className="wf-eyebrow">Around the office</span><h1 className="m3-h1 wf-h1">Office Wi-Fi</h1></span>
      </header>

      <div className="wf-grid">
        <div className="wf-col">
          <section className="m3-card wf-card wf-test" aria-label="Wi-Fi check">
            <Gauge phase={phase} result={result} />
            <div className="wf-test-side">
              <Steps phase={phase} />
              <span role="status" className={`wf-phase${phase === "done" ? (verdict === "slow" ? " slow" : " good") : ""}`}>{phaseText}</span>
              {!running ? (
                <Button className="m3-btn-lg wf-run" onClick={() => void run()}>{phase === "idle" ? "Check the Wi-Fi" : "Check again"}</Button>
              ) : (
                <span className="wf-wait"><LoaderCircle size={20} className="m3-spin" aria-hidden="true" /><span className="m3-small">About 8 seconds. Keep this page open.</span></span>
              )}
            </div>
          </section>

          {running && <Packets caught={caught} onCatch={() => setCaught((n) => n + 1)} />}

          {phase === "error" && (
            <section role="alert" className="m3-card wf-card wf-warn">
              <b>The check didn’t finish</b>
              <span className="m3-body">{error}</span>
            </section>
          )}

          {phase === "done" && result && (
            <section className="m3-card wf-card wf-rise" aria-label="Result">
              <div className="wf-results">
                {([["Download", fmt(result.down), result.down < WIFI_SLOW_DOWN_MBPS], ["Upload", fmt(result.up), false], ["Delay", result.delayMs == null ? "—" : `${result.delayMs} ms`, (result.delayMs ?? 0) > WIFI_MAX_DELAY_MS]] as const).map(([k, v, bad]) => (
                  <span key={k} className="wf-result"><b className={bad ? "bad" : ""}>{v}</b><span className="m3-small">{k}</span></span>
                ))}
              </div>
              {inOffice && saved.status !== "idle" && (
                <div className={`wf-auto${reported ? "" : " wf-auto-calm"}`}>
                  {saved.status === "sending" && <span role="status" className="m3-small wf-strong">Saving your check…</span>}
                  {saved.status === "error" && (
                    <span role="alert" className="m3-small wf-strong">Couldn’t save this check ({saved.message}).{verdict === "slow" && <> <button type="button" className="wf-link" onClick={() => openReport(true, "Slow speed")}>Report it</button></>}</span>
                  )}
                  {saved.status === "sent" && (
                    <>
                      <b className="wf-auto-title">
                        {!reported ? "Where are you sitting?"
                          : saved.repeat ? `You reported this ${Math.max(1, Math.round((Date.now() - Date.parse(reported.createdAt)) / 60_000))} min ago · still ${WIFI_STATUS_LABEL[reported.status ?? "new"]}. Where are you sitting?`
                            : "Reported automatically as slow. Where are you sitting?"}
                      </b>
                      {reported && <Sender name={name} />}
                      <Chips label="Where are you sitting?" options={WIFI_AREAS} value={saved.area} onPick={(a) => void pickArea(a)} />
                      <span className="m3-small">
                        {reported ? (saved.area ? "Thanks. Admins see where, so they know where to look." : "Optional, but it tells admins where to look.")
                          : verdict === "slow" ? "Helps show where the Wi-Fi is slow." : "Helps show where the Wi-Fi is good."}
                      </span>
                    </>
                  )}
                </div>
              )}
              {verdict === "slow" && !reported && inOffice && saved.status === "sent" && (
                <span className="m3-small">Slow for calls. <button type="button" className="wf-link" onClick={() => openReport(true, (result.delayMs ?? 0) > WIFI_MAX_DELAY_MS ? "High delay" : null)}>Report it</button></span>
              )}
              {verdict === "good" && inOffice && (
                <span className="m3-small">Good for calls and uploads. <button type="button" className="wf-link" onClick={() => openReport(true)}>Still having trouble? Report it</button></span>
              )}
              {!inOffice && !days.isPending && (
                <span className="m3-small wf-notin">
                  {verdict === "slow" ? "Check in at the office to report it." : "Reports are for the office Wi-Fi."}
                  <Button variant="tonal" disabled={check.busy} onClick={() => void check.checkIn()}>{check.busy ? <LoaderCircle size={16} className="m3-spin" aria-hidden="true" /> : <MapPin size={16} aria-hidden="true" />}Verify office location</Button>
                </span>
              )}
            </section>
          )}
        </div>

        <div className="wf-col wf-side">
          <OfficeToday areas={checks.data?.office} error={checks.isError} onRetry={() => void checks.refetch()} />
          <YourChecks checks={checks.data?.mine} error={checks.isError} onRetry={() => void checks.refetch()} />
          <section className="m3-card wf-card" aria-labelledby="wf-mine">
            <div className="wf-between"><h2 id="wf-mine" className="m3-title wf-h2">Your reports</h2><span className="m3-small">Admins fix Wi-Fi themselves</span></div>
            {mine.isError ? (
              <span role="alert" className="m3-small">Couldn’t load your reports. <button type="button" className="wf-link" onClick={() => void mine.refetch()}>Try again</button></span>
            ) : mine.isPending ? (
              <span className="m3-small">Loading…</span>
            ) : reports.length === 0 ? (
              <span className="m3-small">No reports yet. Slow checks and reports you send show here with their status.</span>
            ) : (
              <ul className="wf-reports">{reports.map((r) => <MyReport key={r.id} r={r} fresh={r.id === fresh || r.id === "pending"} onReply={sendReply} />)}</ul>
            )}
          </section>
          <Button variant="outlined" className="wf-without" onClick={() => openReport(false)}>Report a problem without testing</Button>
        </div>
      </div>

      <ReportSheet open={sheet} draft={draft} name={name} inOffice={inOffice} busy={check.busy}
        onVerify={() => void check.checkIn()} onClose={() => setSheet(false)}
        onSend={(d) => { setSheet(false); sendReport({ ...d, result: d.withResult ? result : null }); }} />
    </div>
  );
}
