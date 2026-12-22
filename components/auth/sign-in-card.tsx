"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Lappy } from "@/components/m3/lappy";

const SLOW_MS = 6000;

// Sign in (canvas: SignInPhone, SignInDesktop). Phone: one column. Desktop: Lappy panel left, sign-in right.
// The Google button stays a plain <a href> (never next/link): a prefetch would trip the CSP.
export function SignInCard({ googleEnabled, next, greeting, error, errorCode }: {
  googleEnabled: boolean;
  next: string;
  greeting: string;
  error?: string;
  errorCode?: string;
}) {
  const [state, setState] = useState<"idle" | "loading" | "slow">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loading = state !== "idle";

  useEffect(() => {
    // Show an error once: drop ?auth= so a refresh or a reopened tab shows the plain page. Keep ?next=.
    const url = new URL(window.location.href);
    if (url.searchParams.has("auth")) {
      url.searchParams.delete("auth");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    // Back from Google restores this page from the back-forward cache: don't leave it on "Opening Google…".
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      clearTimeout(timer.current);
      setState("idle");
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pageshow", onShow);
      clearTimeout(timer.current);
    };
  }, []);

  const start = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // One sign-in at a time: a second tap must not start a second OAuth flow.
    if (loading) {
      e.preventDefault();
      return;
    }
    setState("loading");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("slow"), SLOW_MS);
  };

  const reset = () => {
    clearTimeout(timer.current);
    setState("idle");
  };

  const actions = (
    <>
      {error && !loading && <p key={errorCode} role="alert" className="si-error">{error}</p>}
      {googleEnabled ? (
        <a href={`/api/auth/google?next=${encodeURIComponent(next)}`} onClick={start} aria-busy={loading || undefined} aria-disabled={loading || undefined} className={`si-google${loading ? " is-loading" : ""}`}>
          {loading ? <span className="si-spin" aria-hidden="true" /> : <GoogleMark />}
          {loading ? "Opening Google…" : "Continue with Google"}
        </a>
      ) : (
        <p role="status" className="si-note">Sign-in isn’t set up on this server yet. Ask an admin.</p>
      )}
      {state === "slow" && (
        <p className="si-slow">Still waiting? Google may have opened in another tab. <button type="button" onClick={reset}>Try again</button></p>
      )}
    </>
  );

  return (
    <div className="m3 si">
      <section className="si-art">
        <span className="si-word si-word-desk">inhouse</span>
        <div className="si-lappy-desk"><Lappy size={240} animated /></div>
      </section>
      <main className="si-main">
        <div className="si-head">
          <div className="si-lappy-phone"><Lappy size={150} animated /></div>
          <span className="si-word si-word-phone">inhouse</span>
          <h1 className="si-greet">{greeting}</h1>
          <p className="si-tag">Tea, snacks, your days and the team, in one place. Use your @innovinlabs.com Google account.</p>
        </div>
        <div className="si-foot">
          <div className="si-card">{actions}</div>
          <Link href="/grievances" className="si-speak">💬 Speak up without signing in</Link>
          <span className="si-hint">New phone? Install inhouse from Help once you’re in.</span>
        </div>
      </main>
    </div>
  );
}

function GoogleMark() {
  return <span className="si-g" aria-hidden="true">G</span>;
}
