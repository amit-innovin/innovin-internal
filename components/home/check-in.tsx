"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button, Card } from "@/components/m3";
import type { DaysView } from "@/lib/days";
import { distanceM } from "@/lib/geo";
import { locationFailure } from "@/lib/locate";
import { MarkDayError, useDays, useMarkDay } from "@/lib/queries";

export type CheckInStep = "idle" | "checking" | "success" | "remote" | "outside" | "blocked" | "no-fix" | "closed" | "manual";
const PROBLEMS: CheckInStep[] = ["outside", "blocked", "no-fix", "closed"];
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
export const timeIST = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso)).replace(/\s?(am|pm)$/i, "");

const skipKey = (today: string) => `inhouse:auto-checkin-skip:${today}`;
const readSkipped = (today: string) => {
  try { return sessionStorage.getItem(skipKey(today)) === "1"; } catch { return false; }
};
const writeSkipped = (today: string, skip: boolean) => {
  try {
    if (skip) sessionStorage.setItem(skipKey(today), "1");
    else sessionStorage.removeItem(skipKey(today));
  } catch { /* ignore private-browsing storage restrictions */ }
};

const readPermission = async (): Promise<"granted" | "denied" | "prompt" | "unknown"> => {
  try {
    if (!("permissions" in navigator)) return "unknown";
    const status = await navigator.permissions.query({ name: "geolocation" });
    return status.state;
  } catch {
    return "unknown";
  }
};

const canUpgradeRemote = (view: DaysView | undefined) => view?.me?.mode === "remote" && !view.me.checkedOut;

const position = () => new Promise<GeolocationPosition>((resolve, reject) => {
  if (!("geolocation" in navigator)) return reject(new Error("unsupported"));
  navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 });
});

export type CheckInController = {
  step: CheckInStep;
  distance: number | null;
  autoCheckedIn: boolean;
  problem: { title: string; body: string } | null;
  canRemote: boolean;
  busy: boolean;
  checkIn: () => Promise<void>;
  checkInRemote: () => void;
  clearToday: () => void;
  dismiss: () => void;
};

const CheckInContext = createContext<CheckInController | null>(null);

function useCheckInEngine(enabled = true): CheckInController {
  const days = useDays().data;
  const mark = useMarkDay();
  const [step, setStep] = useState<CheckInStep>("idle");
  const [distance, setDistance] = useState<number | null>(null);
  const [autoCheckedIn, setAutoCheckedIn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkingRef = useRef(false);
  const autoTriedDate = useRef<string | null>(null);
  const lastWatchAttempt = useRef(0);
  const daysRef = useRef(days);
  daysRef.current = days;
  const markRef = useRef(mark);
  markRef.current = mark;

  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => clearTimer, []);

  const settle = useCallback((next: CheckInStep, ms: number) => {
    clearTimer();
    setStep(next);
    timer.current = setTimeout(() => setStep("idle"), ms);
  }, []);

  const fail = useCallback((error: unknown, silent = false) => {
    checkingRef.current = false;
    if (canUpgradeRemote(daysRef.current)) {
      setStep("idle");
      if (!silent) toast.error(error instanceof Error ? error.message : "That didn't work. Please try again.");
      return;
    }
    if (error instanceof MarkDayError && error.code === "outside") {
      setDistance(error.distanceM ?? null);
      return setStep("outside");
    }
    if (error instanceof MarkDayError && error.code === "location-needed") return setStep("blocked");
    if (error instanceof MarkDayError && error.code === "closed") return setStep("closed");
    setStep("manual");
    toast.error(error instanceof Error ? error.message : "That didn't work. Please try again.");
  }, []);

  const verifyAndSubmit = useCallback(async (trigger: "auto" | "manual") => {
    const view = daysRef.current;
    const upgrading = canUpgradeRemote(view);
    if (!view || (view.me && !upgrading) || checkingRef.current) return;
    if (trigger === "auto" && (!view.canAutoCheckInToday || !view.office || readSkipped(view.today))) {
      if (!view.me && view.canAutoCheckInToday && readSkipped(view.today)) setStep((s) => (s === "idle" ? "manual" : s));
      return;
    }

    if (trigger === "auto") {
      const perm = await readPermission();
      if (perm === "denied") {
        if (!upgrading) setStep("blocked");
        return;
      }
    } else {
      writeSkipped(view.today, false);
    }

    checkingRef.current = true;
    clearTimer();
    if (!upgrading || trigger === "manual") setStep("checking");
    let coords: GeolocationCoordinates;
    try {
      coords = (await position()).coords;
    } catch (error) {
      checkingRef.current = false;
      if (upgrading) {
        setStep("idle");
        if (trigger === "manual") {
          toast.error(locationFailure(error) === "blocked" ? "Turn on location permission to confirm you're at the office" : "Couldn't confirm your location");
        }
        return;
      }
      setStep(locationFailure(error));
      return;
    }

    const latest = daysRef.current;
    const stillUpgrading = canUpgradeRemote(latest);
    if (!latest || (latest.me && !stillUpgrading)) {
      checkingRef.current = false;
      setStep("idle");
      return;
    }

    if (latest.office) {
      const d = Math.round(distanceM(coords.latitude, coords.longitude, latest.office.lat, latest.office.lng));
      if (d > latest.office.radiusM) {
        checkingRef.current = false;
        if (stillUpgrading) {
          setStep("idle");
          if (trigger === "manual") toast.error(`You're about ${km(d)} from the office`);
          return;
        }
        setDistance(d);
        setStep("outside");
        return;
      }
    }

    const startedRemoteAt = stillUpgrading ? latest.me?.at : null;
    markRef.current.mutate(
      { mode: "office", lat: coords.latitude, lng: coords.longitude, accuracyM: coords.accuracy },
      {
        onSuccess: () => {
          checkingRef.current = false;
          setAutoCheckedIn(trigger === "auto");
          if (startedRemoteAt) toast.success(`Switched to office · started remote at ${timeIST(startedRemoteAt)}`);
          settle("success", trigger === "auto" ? 1800 : 1100);
        },
        onError: (e) => fail(e, trigger === "auto"),
      },
    );
  }, [fail, settle]);

  // Automatic check-in on initial open / day rollout, and auto-upgrade when a remote member arrives at the office.
  useEffect(() => {
    if (!enabled || !days) return;
    const upgrading = canUpgradeRemote(days);
    if (days.me && !upgrading) {
      checkingRef.current = false;
      if (step === "checking" || step === "outside" || step === "blocked" || step === "no-fix" || step === "manual") setStep("idle");
      return;
    }
    if (!days.canAutoCheckInToday) {
      if (!days.me) {
        if (days.days.find((d) => d.date === days.today)?.closed) setStep("closed");
        else setStep("manual");
      }
      return;
    }
    if (readSkipped(days.today)) {
      if (!days.me && step === "idle") setStep("manual");
      return;
    }
    if (!days.office) {
      if (!days.me && step === "idle") setStep("manual");
      return;
    }
    const tryKey = upgrading ? `${days.today}:upgrade` : days.today;
    if (autoTriedDate.current !== tryKey) {
      autoTriedDate.current = tryKey;
      void verifyAndSubmit("auto");
    }
  }, [days, enabled, step, verifyAndSubmit]);

  // Background re-check when returning to the app / moving into the office geofence while unchecked-in or remote.
  useEffect(() => {
    const upgrading = canUpgradeRemote(days);
    if (!enabled || !days || (days.me && !upgrading) || !days.canAutoCheckInToday || !days.office || readSkipped(days.today)) return;
    const today = days.today;
    const office = days.office;
    let watchId: number | null = null;
    let permStatus: PermissionStatus | null = null;
    let cancelled = false;

    const tryAutoWhenGranted = async () => {
      const view = daysRef.current;
      if (cancelled || (view?.me && !canUpgradeRemote(view)) || readSkipped(today) || checkingRef.current) return;
      const perm = await readPermission();
      if (perm === "granted") void verifyAndSubmit("auto");
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void tryAutoWhenGranted();
    };
    document.addEventListener("visibilitychange", onVisibility);

    if ("permissions" in navigator) {
      navigator.permissions.query({ name: "geolocation" }).then((status) => {
        if (cancelled) return;
        permStatus = status;
        status.onchange = () => {
          if (status.state === "granted") void verifyAndSubmit("auto");
          else if (status.state === "denied" && !canUpgradeRemote(daysRef.current)) setStep("blocked");
        };
        if (status.state === "granted" && "geolocation" in navigator && navigator.geolocation.watchPosition) {
          watchId = navigator.geolocation.watchPosition(
            (pos) => {
              const now = Date.now();
              if (now - lastWatchAttempt.current < 20_000) return;
              lastWatchAttempt.current = now;
              const d = Math.round(distanceM(pos.coords.latitude, pos.coords.longitude, office.lat, office.lng));
              const view = daysRef.current;
              const canMark = !view?.me || canUpgradeRemote(view);
              if (d <= office.radiusM && canMark && !readSkipped(today) && !checkingRef.current) {
                checkingRef.current = true;
                const startedRemoteAt = canUpgradeRemote(view) ? view?.me?.at : null;
                markRef.current.mutate(
                  { mode: "office", lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy },
                  {
                    onSuccess: () => {
                      checkingRef.current = false;
                      setAutoCheckedIn(true);
                      if (startedRemoteAt) toast.success(`Switched to office · started remote at ${timeIST(startedRemoteAt)}`);
                      settle("success", 1800);
                    },
                    onError: (e) => fail(e, true),
                  },
                );
              }
            },
            () => { /* watch errors are non-fatal; explicit/visibility checks remain available */ },
            { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
          );
        }
      }).catch(() => {});
    }

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (permStatus) permStatus.onchange = null;
      if (watchId !== null && "geolocation" in navigator) navigator.geolocation.clearWatch(watchId);
    };
  }, [days, enabled, fail, settle, verifyAndSubmit]);

  const checkIn = useCallback(() => verifyAndSubmit("manual"), [verifyAndSubmit]);

  const checkInRemote = useCallback(() => {
    const today = daysRef.current?.today;
    if (today) writeSkipped(today, false);
    setAutoCheckedIn(false);
    setStep("checking");
    markRef.current.mutate({ mode: "remote" }, { onSuccess: () => settle("remote", 1100), onError: (e) => fail(e) });
  }, [fail, settle]);

  const clearToday = useCallback(() => {
    const today = daysRef.current?.today;
    if (today) writeSkipped(today, true);
    setAutoCheckedIn(false);
    setStep("manual");
    markRef.current.mutate({ mode: "none" }, { onError: (e) => toast.error(e.message) });
  }, []);

  const canRemote = step === "outside" || step === "blocked" || step === "no-fix" || step === "manual" || step === "checking" || (step === "idle" && !days?.me);
  const problem = !PROBLEMS.includes(step) ? null : {
    title: step === "outside"
      ? `You're about ${distance !== null ? km(distance) : "a long way"} from the office`
      : step === "no-fix"
        ? "Couldn't confirm your location"
        : step === "closed"
          ? "The office is closed today"
          : "Location is off for inhouse",
    body: step === "outside"
      ? "Office check-in happens automatically near the office. Working remotely today? Check in manually below."
      : step === "no-fix"
        ? "Indoors GPS was unavailable. Try checking office location again, or check in remotely below."
        : step === "closed"
          ? "Check-in is off for today."
          : "Turn on location permission for automatic office check-in, or check in remotely manually.",
  };

  return {
    step,
    distance,
    autoCheckedIn,
    problem,
    canRemote,
    busy: step === "checking" || mark.isPending,
    checkIn,
    checkInRemote,
    clearToday,
    dismiss: () => setStep("manual"),
  };
}

/** Provides a single shared automatic background location check-in watcher across the member shell. */
export function CheckInProvider({ children }: { children: ReactNode }) {
  const value = useCheckInEngine();
  return <CheckInContext.Provider value={value}>{children}</CheckInContext.Provider>;
}

/** Reads the shared check-in controller (or creates a local instance if rendered standalone). */
export function useCheckIn(): CheckInController {
  const ctx = useContext(CheckInContext);
  const local = useCheckInEngine(!ctx);
  return ctx ?? local;
}

export function CheckIn({ days }: { days: DaysView }) {
  const { step, autoCheckedIn, problem, canRemote, busy, checkIn, checkInRemote } = useCheckIn();
  if (days.me && step !== "success" && step !== "remote") return null;
  const tone = step === "success" ? "var(--m3-success-container)" : step === "remote" ? "#D3E5F5" : "var(--m3-surface)";

  return (
    <Card aria-label="Check in" role="region" className="m3-stack" style={{ background: tone, transition: "background-color .3s ease" }}>
      {step === "success" ? (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span aria-hidden="true" className="m3-done-mark">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" className="m3-draw" /></svg>
          </span>
          <span>
            <span style={{ display: "block", fontSize: 20, lineHeight: "26px", fontWeight: 600, color: "var(--m3-on-success-container)" }}>You&apos;re in</span>
            <span className="m3-small" style={{ color: "var(--m3-on-success-container)" }}>
              Checked in{days.me ? ` at ${timeIST(days.me.at)}` : ""} · {autoCheckedIn ? "automatic location check" : "location confirmed"}
            </span>
          </span>
        </div>
      ) : step === "remote" ? (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span>
            <span style={{ display: "block", fontSize: 20, lineHeight: "26px", fontWeight: 600, color: "#0C1D29" }}>Working remotely</span>
            <span className="m3-small" style={{ color: "#0C1D29" }}>Checked in remotely{days.me ? ` at ${timeIST(days.me.at)}` : ""}</span>
          </span>
        </div>
      ) : (
        <>
          <h2 className="m3-title" style={{ fontSize: 20, lineHeight: "26px" }}>{days.isOfficeDayToday ? "Today's check-in" : "Not checked in yet"}</h2>
          {step === "checking" ? (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 10 }}><LoaderCircle size={20} className="m3-spin" aria-hidden="true" />Checking your office location…</div>
          ) : problem ? (
            <div role={step === "closed" ? "status" : "alert"} style={{ background: "var(--m3-warn-container)", color: "var(--m3-on-warn-container)", borderRadius: 16, padding: 14, display: "flex", flexDirection: "column", gap: 4 }}>
              <b>{problem.title}</b>
              <span className="m3-body">{problem.body}</span>
            </div>
          ) : (
            <span className="m3-small" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <MapPin size={18} aria-hidden="true" style={{ flex: "none", marginTop: 1 }} />
              Office check-in runs automatically when near the office; remote check-in is manual.
            </span>
          )}
          {step !== "closed" && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {canRemote && <Button className="m3-btn-lg" disabled={busy} onClick={checkInRemote}>Check in remotely</Button>}
              <Button className="m3-btn-lg" variant="outlined" disabled={busy} onClick={() => void checkIn()}>Check in at office</Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
