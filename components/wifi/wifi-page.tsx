"use client";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { saveLastCheck } from "@/lib/wifi-last";
import { ArrowLeft, CheckCircle2, LoaderCircle, MapPin } from "lucide-react";
import { toast } from "sonner";
import { useCheckIn } from "@/components/home/check-in";
import { Button } from "@/components/m3";
import { readError, send } from "@/lib/fetcher";
import { useDays } from "@/lib/queries";
import { measureDownload } from "@/lib/speedtest";
import {
  WIFI_AREAS,
  capMeasuredMbps,
  WIFI_ISSUES,
  WIFI_MAX_NOTE,
  WIFI_SLOW_DOWN_MBPS,
  parseSpeedInput,
  shouldAutoReportWifi,
  validateWifiReportInput,
  wifiVerdict,
  type WifiValidationErrors,
} from "@/lib/wifi-rules";

const MIN_MS = 8000;
type Result = { down: number; up: number | null; delayMs: number | null };
type AutoReportState =
  | { status: "idle" }
  | { status: "sending" }
  | { status: "sent"; id: string; editToken: string; updated: boolean }
  | { status: "error"; message: string };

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

// "While you wait: catch the packets." Just for fun; the test runs either way.
function Packets({ onCatch, caught }: { onCatch: () => void; caught: number }) {
  const [pos, setPos] = useState({ x: 40, y: 40 });
  useEffect(() => {
    const t = setInterval(() => setPos({ x: 8 + Math.round(Math.random() * 78), y: 10 + Math.round(Math.random() * 70) }), 800);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="m3-stack" style={{ gap: 6 }}>
      <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>While you wait: catch the packets</span>
      <div style={{ position: "relative", height: 180, borderRadius: 16, background: "var(--m3-surface-container)", overflow: "hidden" }}>
        <button type="button" aria-label="Catch the packet" onClick={onCatch}
          style={{ position: "absolute", left: `${pos.x}%`, top: `${pos.y}%`, width: 44, height: 44, borderRadius: 12, border: 0, background: "var(--m3-primary)", color: "var(--m3-on-primary)", fontWeight: 700, cursor: "pointer", transition: "left .3s ease, top .3s ease" }}>01</button>
      </div>
      <span className="m3-small" aria-live="polite">{caught} caught · Just for fun. The test runs either way.</span>
    </div>
  );
}

type ReportFormProps = {
  heading: string;
  submitLabel: string;
  subtitle: string;
  hasMeasuredSpeed: boolean;
  showManualFields: boolean;
  area: string | null;
  onAreaChange: (a: string) => void;
  issue: string;
  onIssueChange: (issue: string) => void;
  manualSpeed: string;
  onManualSpeedChange: (val: string) => void;
  note: string;
  onNoteChange: (val: string) => void;
  sending: boolean;
  onSubmitReport: (validated: { area: string | null; note: string; manualDownMbps: number | null }) => Promise<void>;
};

function WifiReportForm({
  heading,
  submitLabel,
  subtitle,
  hasMeasuredSpeed,
  showManualFields,
  area,
  onAreaChange,
  issue,
  onIssueChange,
  manualSpeed,
  onManualSpeedChange,
  note,
  onNoteChange,
  sending,
  onSubmitReport,
}: ReportFormProps) {
  const [errors, setErrors] = useState<WifiValidationErrors>({});
  const [touched, setTouched] = useState<{ area?: boolean; speed?: boolean; note?: boolean }>({});
  const areaButtonsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const speedRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  const effectiveManualSpeed = showManualFields ? manualSpeed : undefined;
  const runValidation = (next: { area?: string | null; speed?: string; note?: string } = {}) =>
    validateWifiReportInput({
      area: next.area !== undefined ? next.area : area,
      note: next.note !== undefined ? next.note : note,
      hasMeasuredSpeed,
      manualSpeedRaw: showManualFields ? (next.speed !== undefined ? next.speed : effectiveManualSpeed) : undefined,
      requireArea: true,
    });

  const handleAreaSelect = (selected: string) => {
    onAreaChange(selected);
    if (errors.area) setErrors((prev) => ({ ...prev, area: undefined }));
  };

  const handleSpeedBlur = () => {
    setTouched((prev) => ({ ...prev, speed: true }));
    if (!showManualFields) return;
    const res = parseSpeedInput(manualSpeed);
    setErrors((prev) => ({ ...prev, downMbps: res.ok ? undefined : res.error }));
  };

  const handleNoteBlur = () => {
    setTouched((prev) => ({ ...prev, note: true }));
    const res = runValidation({ note });
    setErrors((prev) => ({ ...prev, note: res.ok ? undefined : res.errors.note }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched({ area: true, speed: true, note: true });
    const res = runValidation();
    if (!res.ok) {
      setErrors(res.errors);
      if (res.errors.area) areaButtonsRef.current[0]?.focus();
      else if (res.errors.downMbps) speedRef.current?.focus();
      else if (res.errors.note) noteRef.current?.focus();
      return;
    }
    setErrors({});
    const formattedNote = showManualFields && issue && res.note && !res.note.toLowerCase().startsWith(issue.toLowerCase())
      ? `${issue}: ${res.note}`.slice(0, WIFI_MAX_NOTE)
      : res.note;
    await onSubmitReport({ area: res.area, note: formattedNote, manualDownMbps: res.manualDownMbps });
  };

  const fieldBorder = (hasError: boolean) => `1.5px solid ${hasError ? "var(--m3-error)" : "var(--m3-outline)"}`;

  return (
    <section id="wifi-report-section" aria-labelledby="wifi-report" className="m3-card m3-stack" style={{ gap: 14 }}>
      <div>
        <h2 id="wifi-report" className="m3-title">{heading}</h2>
        <span className="m3-small">{subtitle}</span>
      </div>
      <form id="wifi-report-form" aria-labelledby="wifi-report" noValidate onSubmit={handleSubmit} className="m3-stack" style={{ gap: 14 }}>

      <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <legend id="wifi-area-legend" className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)", padding: 0 }}>
          Where are you sitting? <span aria-hidden="true" style={{ color: "var(--m3-error)" }}>*</span>
        </legend>
        <div
          role="radiogroup"
          aria-labelledby="wifi-area-legend"
          aria-required="true"
          aria-invalid={errors.area ? "true" : "false"}
          aria-describedby={errors.area ? "wifi-area-err" : undefined}
          style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
        >
          {WIFI_AREAS.map((a, idx) => (
            <button
              key={a}
              ref={(el) => { areaButtonsRef.current[idx] = el; }}
              type="button"
              role="radio"
              aria-checked={area === a}
              onClick={() => handleAreaSelect(a)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowDown" && e.key !== "ArrowLeft" && e.key !== "ArrowUp") return;
                e.preventDefault();
                const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
                const nextIdx = (idx + delta + WIFI_AREAS.length) % WIFI_AREAS.length;
                handleAreaSelect(WIFI_AREAS[nextIdx]);
                areaButtonsRef.current[nextIdx]?.focus();
              }}
              style={{
                minHeight: 44,
                padding: "0 14px",
                borderRadius: 10,
                fontFamily: "inherit",
                fontSize: 14,
                fontWeight: 600,
                cursor: "pointer",
                border: area === a ? "2px solid var(--m3-secondary-container)" : fieldBorder(!!errors.area),
                background: area === a ? "var(--m3-secondary-container)" : "transparent",
                color: area === a ? "var(--m3-on-secondary-container)" : "var(--m3-on-surface)",
              }}
            >
              {a}
            </button>
          ))}
        </div>
        {errors.area && (
          <span id="wifi-area-err" role="alert" className="m3-small" style={{ color: "var(--m3-error)", fontWeight: 600 }}>
            Error: {errors.area}
          </span>
        )}
      </fieldset>

      {showManualFields && (
        <>
          <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            <legend id="wifi-issue-legend" className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)", padding: 0 }}>
              What&apos;s happening?
            </legend>
            <div role="radiogroup" aria-labelledby="wifi-issue-legend" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {WIFI_ISSUES.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={issue === kind}
                  onClick={() => onIssueChange(kind)}
                  style={{
                    minHeight: 40,
                    padding: "0 12px",
                    borderRadius: 10,
                    fontFamily: "inherit",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                    border: issue === kind ? "2px solid var(--m3-primary)" : "1px solid var(--m3-outline-variant)",
                    background: issue === kind ? "var(--m3-primary-container)" : "transparent",
                    color: issue === kind ? "var(--m3-on-primary-container)" : "var(--m3-on-surface)",
                  }}
                >
                  {kind}
                </button>
              ))}
            </div>
          </fieldset>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label htmlFor="wifi-speed" className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>
              Observed speed in Mbps (optional)
            </label>
            <span id="wifi-speed-hint" className="m3-small">
              Enter 0–10,000 if you checked speed elsewhere, or leave blank.
            </span>
            <input
              ref={speedRef}
              id="wifi-speed"
              name="downMbps"
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              value={manualSpeed}
              aria-invalid={errors.downMbps ? "true" : "false"}
              aria-describedby={errors.downMbps ? "wifi-speed-hint wifi-speed-err" : "wifi-speed-hint"}
              onChange={(e) => {
                const nextVal = e.target.value;
                onManualSpeedChange(nextVal);
                if (errors.downMbps && parseSpeedInput(nextVal).ok) {
                  setErrors((prev) => ({ ...prev, downMbps: undefined }));
                }
              }}
              onBlur={handleSpeedBlur}
              placeholder="e.g., 14.5"
              style={{
                minHeight: 48,
                borderRadius: 12,
                border: fieldBorder(!!errors.downMbps),
                padding: "0 12px",
                font: "inherit",
                fontSize: "max(1rem, 1em)",
                background: "var(--m3-surface)",
              }}
            />
            {errors.downMbps && touched.speed && (
              <span id="wifi-speed-err" role="alert" className="m3-small" style={{ color: "var(--m3-error)", fontWeight: 600 }}>
                Error: {errors.downMbps}
              </span>
            )}
          </div>
        </>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <label htmlFor="wifi-note" className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>
            {hasMeasuredSpeed ? "Anything else? (optional)" : <>Issue details <span aria-hidden="true" style={{ color: "var(--m3-error)" }}>*</span></>}
          </label>
          <span className="m3-small" aria-hidden="true">{note.trim().length}/{WIFI_MAX_NOTE}</span>
        </div>
        <span id="wifi-note-hint" className="m3-small">
          {hasMeasuredSpeed
            ? "Optional context (3–300 characters if entered)."
            : "Describe what failed, e.g. calls drop or Wi-Fi disconnects (5–300 characters)."}
        </span>
        <textarea
          ref={noteRef}
          id="wifi-note"
          name="note"
          rows={2}
          maxLength={WIFI_MAX_NOTE}
          required={!hasMeasuredSpeed}
          enterKeyHint="done"
          value={note}
          aria-invalid={errors.note ? "true" : "false"}
          aria-describedby={errors.note ? "wifi-note-hint wifi-note-err" : "wifi-note-hint"}
          onChange={(e) => {
            const nextVal = e.target.value;
            onNoteChange(nextVal);
            if (errors.note && runValidation({ note: nextVal }).ok) {
              setErrors((prev) => ({ ...prev, note: undefined }));
            }
          }}
          onBlur={handleNoteBlur}
          placeholder={hasMeasuredSpeed ? "Calls keep freezing…" : "e.g., Meeting room Wi-Fi keeps disconnecting on Google Meet"}
          style={{
            minHeight: 68,
            borderRadius: 12,
            border: fieldBorder(!!errors.note),
            padding: "10px 12px",
            font: "inherit",
            fontSize: "max(1rem, 1em)",
            background: "var(--m3-surface)",
            resize: "vertical",
          }}
        />
        {errors.note && touched.note && (
          <span id="wifi-note-err" role="alert" className="m3-small" style={{ color: "var(--m3-error)", fontWeight: 600 }}>
            Error: {errors.note}
          </span>
        )}
      </div>

      <Button type="submit" disabled={sending} style={{ minHeight: 48 }}>{sending ? "Sending…" : submitLabel}</Button>
      </form>
    </section>
  );
}

// Wi-Fi check from the Material 3 prototype: run it, auto-report < 30 Mbps in office,
// or report an office Wi-Fi issue directly with validated inputs. Reports keep no identity.
export function WifiPage() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const days = useDays();
  const check = useCheckIn();
  const client = useQueryClient();
  const inOffice = days.data?.me?.mode === "office";

  const [state, setState] = useState<"idle" | "running" | "done" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [caught, setCaught] = useState(0);
  const [showManualForm, setShowManualForm] = useState(false);
  const [reportAnyway, setReportAnyway] = useState(false);
  const [area, setArea] = useState<string | null>(null);
  const [issue, setIssue] = useState<string>(WIFI_ISSUES[0]);
  const [manualSpeed, setManualSpeed] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [autoReport, setAutoReport] = useState<AutoReportState>({ status: "idle" });

  const started = useRef(false);
  const mounted = useRef(true);
  const runId = useRef(0);
  const autoReportedRunId = useRef<number | null>(null);
  const areaRef = useRef<string | null>(null);
  areaRef.current = area;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      runId.current += 1;
    };
  }, []);

  const submitAutoReport = async (measured: Result, targetRun: number) => {
    setAutoReport({ status: "sending" });
    const res = await send("/api/wifi", {
      method: "POST",
      json: {
        quality: "poor",
        downMbps: capMeasuredMbps(measured.down),
        upMbps: capMeasuredMbps(measured.up ?? 0),
        area: areaRef.current,
        note: `Auto-reported: download below ${WIFI_SLOW_DOWN_MBPS} Mbps`,
      },
    });
    if (!mounted.current || runId.current !== targetRun) return;
    if (!res.ok) {
      setAutoReport({ status: "error", message: await readError(res) });
      return;
    }
    const created = (await res.json().catch(() => null)) as { id?: string; editToken?: string } | null;
    await client.invalidateQueries({ queryKey: ["wifi"] });
    if (created?.id && created.editToken) {
      setAutoReport({ status: "sent", id: created.id, editToken: created.editToken, updated: false });
    } else {
      setAutoReport({ status: "error", message: "Reported, though follow-up edits are unavailable." });
    }
  };

  const run = async () => {
    const id = ++runId.current;
    autoReportedRunId.current = null;
    setState("running");
    setError("");
    setCaught(0);
    setResult(null);
    setShowManualForm(false);
    setReportAnyway(false);
    setNote("");
    setManualSpeed("");
    setAutoReport({ status: "idle" });

    const begin = performance.now();
    const down = await measureDownload();
    const [upRes, delayRes] = await Promise.allSettled([measureUpload(), measureDelay()]);
    const wait = MIN_MS - (performance.now() - begin);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (!mounted.current || runId.current !== id) return;
    if (!("mbps" in down)) {
      setError(down.error);
      setState("error");
      return;
    }
    if (upRes.status === "rejected" && delayRes.status === "rejected") {
      setError("Couldn't measure upload or delay. Check your connection and try again.");
      setState("error");
      return;
    }
    const measured: Result = {
      down: down.mbps,
      up: upRes.status === "fulfilled" ? upRes.value : null,
      delayMs: delayRes.status === "fulfilled" ? delayRes.value : null,
    };
    setResult(measured);
    saveLastCheck({ ...measured, down: capMeasuredMbps(measured.down) });
    setState("done");
  };

  // Automatically file a report when a completed speed check is below 30 Mbps at the office.
  useEffect(() => {
    if (state !== "done" || !result || !inOffice) return;
    if (!shouldAutoReportWifi(result.down)) return;
    if (autoReportedRunId.current === runId.current) return;
    autoReportedRunId.current = runId.current;
    void submitAutoReport(result, runId.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inOffice, result, state]);

  useEffect(() => {
    if (params.get("check") === "1" && !started.current) {
      started.current = true;
      replace("/wifi", { scroll: false });
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const verdict = result ? wifiVerdict({ down: result.down, up: result.up ?? 0, delayMs: result.delayMs ?? 0 }) : null;
  const autoTriggered = !!result && shouldAutoReportWifi(result.down);

  const sendReport = async (validated: { area: string | null; note: string; manualDownMbps: number | null }) => {
    setSending(true);
    if (autoReport.status === "sent") {
      const res = await send("/api/wifi", {
        method: "PATCH",
        json: { id: autoReport.id, editToken: autoReport.editToken, area: validated.area, note: validated.note },
      });
      setSending(false);
      if (!res.ok) return void toast.error(await readError(res));
      await client.invalidateQueries({ queryKey: ["wifi"] });
      setAutoReport({ ...autoReport, updated: true });
      setState("sent");
      return;
    }

    const downVal = result ? capMeasuredMbps(result.down) : validated.manualDownMbps;
    const quality = result
      ? verdict === "slow" ? "poor" : "good"
      : "poor";
    const res = await send("/api/wifi", {
      method: "POST",
      json: {
        quality,
        ...(downVal !== null ? { downMbps: downVal } : {}),
        ...(result?.up != null ? { upMbps: capMeasuredMbps(result.up) } : {}),
        area: validated.area,
        note: validated.note,
      },
    });
    setSending(false);
    if (!res.ok) return void toast.error(await readError(res));
    await client.invalidateQueries({ queryKey: ["wifi"] });
    setShowManualForm(false);
    setState("sent");
  };

  const showPostTestManualForm =
    state === "done" && inOffice && ((verdict === "slow" && !autoTriggered) || autoReport.status === "error" || (verdict === "good" && reportAnyway));

  return (
    <div className="m3 m3-page m3-stack">
      <header style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0" }}>
        <Link href="/" className="m3-btn m3-btn-text" aria-label="Back to home" style={{ width: 44, padding: 0 }}><ArrowLeft size={22} aria-hidden="true" /></Link>
        <h1 className="m3-h1" style={{ fontSize: 28, lineHeight: "36px" }}>Wi-Fi check</h1>
      </header>

      <section className="m3-card m3-stack" style={{ gap: 12 }}>
        <p className="m3-body" style={{ margin: 0 }}>
          About 8 seconds. Below {WIFI_SLOW_DOWN_MBPS} Mbps at the office, admins get it automatically.
        </p>
        {state !== "running" && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span className="m3-small" style={{ flex: "1 1 220px" }}>
                {days.isPending ? "Checking your attendance status…"
                  : days.isError ? "Couldn't check your attendance status right now."
                  : inOffice ? "You're checked in at the office, so you can report problems to admins."
                  : "You're not checked in. The check still runs, but reports are for the office Wi-Fi only."}
              </span>
              {!days.isPending && !inOffice && (
                <Button variant="tonal" disabled={check.busy} onClick={() => void check.checkIn()}>
                  {check.busy ? <LoaderCircle size={16} className="m3-spin" aria-hidden="true" /> : <MapPin size={16} aria-hidden="true" />}
                  Verify office location
                </Button>
              )}
            </div>
            {state === "idle" && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button className="m3-btn-lg" onClick={() => void run()}>Run check</Button>
                <Button className="m3-btn-lg" variant="outlined" aria-expanded={showManualForm} onClick={() => setShowManualForm((v) => !v)}>
                  {showManualForm ? "Hide report form" : "Report a Wi-Fi problem"}
                </Button>
              </div>
            )}
          </>
        )}
        {state === "running" && (
          <>
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 10 }}><LoaderCircle size={20} className="m3-spin" aria-hidden="true" />Testing download, upload and delay…</div>
            <Packets caught={caught} onCatch={() => setCaught((n) => n + 1)} />
          </>
        )}
      </section>

      {state === "idle" && showManualForm && (
        inOffice ? (
          <WifiReportForm
            heading="Report it to admins"
            submitLabel="Send report"
            subtitle="Report disconnects, dead spots, or slow Wi-Fi directly. Your identity is never recorded."
            hasMeasuredSpeed={false}
            showManualFields
            area={area}
            onAreaChange={setArea}
            issue={issue}
            onIssueChange={setIssue}
            manualSpeed={manualSpeed}
            onManualSpeedChange={setManualSpeed}
            note={note}
            onNoteChange={setNote}
            sending={sending}
            onSubmitReport={sendReport}
          />
        ) : (
          <section aria-label="Verify office check-in to report" className="m3-card m3-stack" style={{ gap: 10, background: "var(--m3-warn-container)", color: "var(--m3-on-warn-container)" }}>
            <b>Check in at the office to submit a Wi-Fi report</b>
            <span className="m3-body">Office Wi-Fi reports only accept submissions from devices checked in at the office.</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button disabled={check.busy} onClick={() => void check.checkIn()}>Verify office location</Button>
            </div>
          </section>
        )
      )}

      {state === "error" && (
        <section role="alert" className="m3-card m3-stack" style={{ gap: 10, background: "var(--m3-warn-container)", color: "var(--m3-on-warn-container)" }}>
          <h2 className="m3-title">Speed check didn&apos;t finish</h2>
          <p className="m3-body" style={{ margin: 0 }}>{error}</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button variant="outlined" onClick={() => void run()}>Try again</Button>
            {inOffice && <Button variant="tonal" onClick={() => { setState("idle"); setShowManualForm(true); }}>Report problem anyway</Button>}
          </div>
        </section>
      )}

      {(state === "done" || state === "sent") && result && (
        <section aria-labelledby="wifi-verdict" className="m3-card m3-stack" style={{ gap: 10, background: verdict === "slow" ? "var(--m3-warn-container)" : "var(--m3-success-container)" }}>
          <h2 id="wifi-verdict" className="m3-title">{verdict === "slow" ? "The connection is slow right now" : "The connection looks good"}</h2>
          <span className="m3-small" style={{ color: "inherit" }}>You caught {caught} packet{caught === 1 ? "" : "s"} while you waited.</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            {[[result.down, "Mbps down"], [result.up ?? "—", "Mbps up"], [result.delayMs ?? "—", "ms delay"]].map(([n, label]) => (
              <span key={label as string} style={{ display: "flex", flexDirection: "column" }}><b style={{ fontSize: 24, fontVariantNumeric: "tabular-nums" }}>{n}</b><span className="m3-small" style={{ color: "inherit" }}>{label}</span></span>
            ))}
          </div>
          {autoReport.status === "sending" && (
            <div role="status" className="m3-small" style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
              <LoaderCircle size={16} className="m3-spin" aria-hidden="true" />
              Below {WIFI_SLOW_DOWN_MBPS} Mbps — reporting automatically to admins…
            </div>
          )}
          {autoReport.status === "sent" && (
            <div role="status" className="m3-small" style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
              <CheckCircle2 size={16} aria-hidden="true" />
              Automatically reported to admins (below {WIFI_SLOW_DOWN_MBPS} Mbps)
            </div>
          )}
          {autoReport.status === "error" && (
            <span role="alert" className="m3-small" style={{ fontWeight: 600 }}>
              Couldn&apos;t auto-report automatically ({autoReport.message}). Use the form below to send it manually.
            </span>
          )}
        </section>
      )}

      {state === "done" && verdict === "slow" && !inOffice && (
        <p className="m3-small" style={{ margin: "0 4px" }}>Check in to report office Wi-Fi problems.</p>
      )}
      {state === "done" && verdict === "good" && inOffice && !reportAnyway && (
        <p className="m3-small" style={{ margin: "0 4px" }}>Looks fine from here. Calls still dropping? <button type="button" className="m3-btn m3-btn-text" style={{ height: 32, padding: "0 4px" }} onClick={() => setReportAnyway(true)}>Report anyway</button></p>
      )}

      {state === "done" && autoReport.status === "sent" && inOffice && (
        <WifiReportForm
          heading="Add where you're sitting"
          submitLabel="Save details"
          subtitle="Your slow-speed report was sent automatically. Add your seating zone or details so admins know where to look."
          hasMeasuredSpeed
          showManualFields={false}
          area={area}
          onAreaChange={setArea}
          issue={issue}
          onIssueChange={setIssue}
          manualSpeed={manualSpeed}
          onManualSpeedChange={setManualSpeed}
          note={note}
          onNoteChange={setNote}
          sending={sending}
          onSubmitReport={sendReport}
        />
      )}

      {showPostTestManualForm && (
        <WifiReportForm
          heading="Report it to admins"
          submitLabel="Send report"
          subtitle="Your result is attached. Pick your seating area so admins know where the issue is."
          hasMeasuredSpeed
          showManualFields={false}
          area={area}
          onAreaChange={setArea}
          issue={issue}
          onIssueChange={setIssue}
          manualSpeed={manualSpeed}
          onManualSpeedChange={setManualSpeed}
          note={note}
          onNoteChange={setNote}
          sending={sending}
          onSubmitReport={sendReport}
        />
      )}

      {state === "sent" && (
        <section className="m3-card m3-stack" style={{ gap: 8 }} role="status">
          <h2 className="m3-title">Sent to admins with your result</h2>
        </section>
      )}

      {(state === "done" || state === "sent") && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button variant="outlined" onClick={() => void run()}>Run again</Button>
          {state === "sent" && inOffice && (
            <Button variant="text" onClick={() => { setResult(null); setArea(null); setIssue(WIFI_ISSUES[0]); setNote(""); setManualSpeed(""); setReportAnyway(false); setAutoReport({ status: "idle" }); setState("idle"); setShowManualForm(true); }}>
              Report another issue
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
