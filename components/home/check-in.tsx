"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { showUndoToast } from "@/components/m3/undo-toast";
import type { DaysView } from "@/lib/days";
import { distanceM } from "@/lib/geo";
import { locationFailure } from "@/lib/locate";
import { MarkDayError, useDays, useMarkDay, type Dropped } from "@/lib/queries";

export type CheckInStep = "idle" | "checking" | "success" | "remote" | "outside" | "blocked" | "no-fix" | "closed" | "manual";
const PROBLEMS: CheckInStep[] = ["outside", "blocked", "no-fix", "closed"];
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

const skipKey = (today: string) => `inhouse:auto-checkin-skip:${today}`;
const readSkipped = (today: string) => {
  try { return localStorage.getItem(skipKey(today)) === "1"; } catch { return false; }
};
// Kept in localStorage so it lasts the day, not just until the app is closed. The server also
// remembers a change to remote (canAutoCheckInToday), which covers your other devices.
const writeSkipped = (today: string, skip: boolean) => {
  try {
    const old = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k?.startsWith(skipKey("")) && k !== skipKey(today));
    for (const k of old) localStorage.removeItem(k!);
    if (skip) localStorage.setItem(skipKey(today), "1");
    else localStorage.removeItem(skipKey(today));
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
  // canAsk: location is what's in the way, so an admin can mark them in instead.
  problem: { title: string; body: string; canAsk: boolean } | null;
  canRemote: boolean;
  busy: boolean;
  checkIn: () => Promise<void>;
  checkInRemote: () => void;
  // Change today from office to remote. Automatic check-in stays off for the rest of the day, so
  // being near the office doesn't switch you straight back.
  switchToRemote: (onDone?: (dropped?: Dropped) => void) => void;
  dismiss: () => void;
};

// "Changed to remote today", plus anything taken off today's order because of it.
export const remoteText = (d?: Dropped) =>
  !d ? "Changed to remote today" : `Changed to remote today. Your ${d.tea && d.snack ? "tea and snack were" : d.tea ? "tea was" : "snack was"} taken off today's order`;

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
  // Undo of a manual switch to office goes back to remote (set once switchToRemote exists below).
  const switchRef = useRef<() => void>(() => {});

  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => clearTimer, []);

  const settle = useCallback((next: CheckInStep, ms: number) => {
    clearTimer();
    setStep(next);
    timer.current = setTimeout(() => setStep("idle"), ms);
  }, []);

  const fail = useCallback((error: unknown, silent = false) => {
    checkingRef.current = false;
    // Trying to switch a remote day by itself fails quietly; a tap says why, like any other check-in.
    if (silent && canUpgradeRemote(daysRef.current)) return setStep("idle");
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
      if (upgrading && trigger === "auto") return setStep("idle");
      const why = locationFailure(error);
      // The message may already be on screen, so a tap that changes nothing still answers.
      if (trigger === "manual") toast.error(why === "blocked" ? "Location is still off for inhouse" : "Couldn't confirm your location");
      setStep(why);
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
        if (stillUpgrading && trigger === "auto") return setStep("idle");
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
          if (startedRemoteAt) {
            if (trigger === "manual") showUndoToast({ text: "Changed to in the office today", onUndo: () => switchRef.current() });
            else toast.success("Switched to office");
          }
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
                      if (startedRemoteAt) toast.success("Switched to office");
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

  const switchToRemote = useCallback((onDone?: (dropped?: Dropped) => void) => {
    const today = daysRef.current?.today;
    if (today) writeSkipped(today, true);
    setAutoCheckedIn(false);
    markRef.current.mutate({ mode: "remote" }, { onSuccess: (r) => onDone?.(r.dropped), onError: (e) => toast.error(e.message) });
  }, []);

  switchRef.current = () => switchToRemote();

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
      ? "Working remotely today? Choose Remote. If you're at the office, try again or ask an admin to mark you in."
      : step === "no-fix"
        ? "GPS can be weak indoors. Try again, or ask an admin to mark you in."
        : step === "closed"
          ? "Check-in is off for today."
          : "Allow location for inhouse in your browser or phone settings, then tap In the office again. Can't turn it on? Ask an admin to mark you in.",
    canAsk: step !== "closed",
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
    switchToRemote,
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
