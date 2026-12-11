"use client";
// Browser wiring for telemetry: track() queues events, the queue posts batches.
import { cleanEvent, isBlockedRoute, normalizeRoute, type UsageEventName } from "@/lib/usage";
import { createUsageQueue } from "@/lib/usage-queue";

// Telemetry is fire-and-forget: it deliberately bypasses lib/fetcher's `send`, which would
// invalidate the workspace and notification caches on every flush.
const queue = createUsageQueue({
  post(batch, viaBeacon) {
    const body = JSON.stringify({ events: batch });
    try {
      if (viaBeacon && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon("/api/usage", new Blob([body], { type: "application/json" }));
        return;
      }
      // A 429 or a network error drops the batch; nothing is retried.
      void fetch("/api/usage", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body }).catch(() => {});
    } catch { /* dropped */ }
  },
});

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  window.addEventListener("pagehide", () => queue.flush(true));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") queue.flush(true); });
}

// Once the page has been on Speak up, measure nothing more until a full reload: vitals cover the
// whole document and report later under another route, and a gap in page views would reveal the visit.
// Events queued before this point stay queued and flush as usual.
let dark = false;

export function track(name: UsageEventName, props: Record<string, string | number> = {}): void {
  if (typeof window === "undefined" || dark) return;
  if (isBlockedRoute(window.location.pathname)) { dark = true; return; }
  const route = normalizeRoute(window.location.pathname);
  if (route === null) return;
  const event = cleanEvent({ name, route, props });
  if (!event) return;
  wire();
  queue.add(event);
}
