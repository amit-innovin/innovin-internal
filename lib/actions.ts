"use client";
// The two ways a tap writes. Instant (it only affects you): the change shows and saves at once,
// and Undo writes the reversal. Held (it reaches someone else): nothing is sent until the Undo
// toast runs out, so Undo never pings anyone. Claims never get either.
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { showUndoToast } from "@/components/m3/undo-toast";
import { readError, send } from "@/lib/fetcher";
import { createHeldSends, type HeldRequest } from "@/lib/held";
import type { Feature } from "@/lib/usage";
import { track } from "@/lib/usage-client";

export type { HeldRequest };

const HELD_MS = 5000;

// Why a held send failed, kept until its onSent reads it (only ever set for a failed send).
const failures = new WeakMap<HeldRequest, string>();

async function commit(req: HeldRequest, keepalive: boolean): Promise<boolean> {
  if (keepalive) {
    // The page is being hidden or unloaded. send() would invalidate client caches the page won't
    // use again and has no way to outlive the unload; a bare keepalive fetch is the one request
    // the browser lets finish after the page goes away.
    try {
      const res = await fetch(req.url, {
        method: req.method,
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        ...(req.json !== undefined && { body: JSON.stringify(req.json) }),
      });
      if (!res.ok) failures.set(req, await readError(res));
      return res.ok;
    } catch {
      return false;
    }
  }
  const res = await send(req.url, { method: req.method, json: req.json });
  if (!res.ok) failures.set(req, await readError(res));
  return res.ok;
}

// One queue for the whole app, so a page hide flushes every held send exactly once.
const held = createHeldSends({ commit, delayMs: HELD_MS });

let wired = false;
function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  // Both can fire for one hide; flushAll empties the queue, so the second finds nothing to send.
  window.addEventListener("pagehide", () => held.flushAll());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") held.flushAll(); });
}

export function useInstantAction<V, D>(o: {
  feature: Feature;
  queryKey: QueryKey;
  request: (v: V) => HeldRequest;
  apply: (data: D | undefined, v: V) => D | undefined;
  reverse: (v: V) => V | null;
  message: (v: V) => string;
}): (v: V) => void {
  const qc = useQueryClient();

  async function run(v: V, offerUndo: boolean) {
    await qc.cancelQueries({ queryKey: o.queryKey });
    const snapshot = qc.getQueryData<D>(o.queryKey);
    qc.setQueryData<D>(o.queryKey, (d) => o.apply(d, v));
    const req = o.request(v);
    const res = await send(req.url, { method: req.method, json: req.json });
    if (res.ok) {
      if (offerUndo) {
        showUndoToast({
          text: o.message(v),
          onUndo: () => {
            const back = o.reverse(v);
            if (back === null) return;
            track("undo", { feature: o.feature });
            void run(back, false);
          },
        });
      }
    } else {
      qc.setQueryData<D>(o.queryKey, snapshot);
      toast.error(await readError(res));
      track("mutation_error", { feature: o.feature });
    }
    void qc.invalidateQueries({ queryKey: o.queryKey });
  }

  // Every call stands alone: no shared pending flag, so one row never disables another.
  return (v: V) => { void run(v, true); };
}

export function useHeldSend<V, D = unknown>(o: {
  feature: Feature;
  key: (v: V) => string;
  request: (v: V) => HeldRequest;
  message: (v: V) => string;
  queryKey?: QueryKey;
  apply?: (data: D | undefined, v: V) => D | undefined;
  onSent?: (v: V) => void;
}): (v: V) => void {
  const qc = useQueryClient();

  return (v: V) => {
    wire();
    const { queryKey, apply } = o;
    let snapshot: D | undefined;
    if (queryKey && apply) {
      // Stop a refetch already in flight from overwriting the optimistic state.
      void qc.cancelQueries({ queryKey });
      snapshot = qc.getQueryData<D>(queryKey);
      qc.setQueryData<D>(queryKey, (d) => apply(d, v));
    }
    const restore = () => { if (queryKey && apply) qc.setQueryData<D>(queryKey, snapshot); };
    const key = o.key(v);
    const req = o.request(v);

    const toastId = showUndoToast({
      text: o.message(v),
      heldMs: HELD_MS,
      onUndo: () => {
        // Too late once it has gone out (a page hide flushes early); the toast just closes.
        if (!held.undo(key)) return;
        restore();
        track("held_send", { feature: o.feature, outcome: "undone" });
      },
    });

    held.hold(key, req, (ok) => {
      toast.dismiss(toastId);
      if (ok) {
        track("held_send", { feature: o.feature, outcome: "sent" });
        o.onSent?.(v);
      } else {
        restore();
        toast.error(failures.get(req) ?? "That didn't send. Please try again.");
      }
      if (queryKey) void qc.invalidateQueries({ queryKey });
    });
  };
}
