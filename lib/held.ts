// Held sends: actions that reach someone else (a wave, a nudge, an admin decision) wait out the
// Undo toast before they are sent, so Undo never pings anyone. Pure: the browser wiring
// (timers, fetch, page-hide flushing) lives in lib/actions.ts.

export type HeldRequest = { url: string; method: "POST" | "PATCH" | "DELETE"; json?: unknown };

type Timer = unknown;

type Held = { req: HeldRequest; onSent?: (ok: boolean) => void; timer: Timer };

export function createHeldSends(o: {
  commit(req: HeldRequest, keepalive: boolean): Promise<boolean>;
  delayMs?: number;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (t: Timer) => void;
}) {
  const delayMs = o.delayMs ?? 5000;
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const held = new Map<string, Held>();

  // Removes the send from the queue before committing it, so it can only ever go out once.
  function release(key: string, keepalive: boolean) {
    const h = held.get(key);
    if (!h) return;
    held.delete(key);
    clearTimer(h.timer);
    let sent: Promise<boolean>;
    try { sent = o.commit(h.req, keepalive); } catch { sent = Promise.resolve(false); }
    sent.then((ok) => h.onSent?.(ok), () => h.onSent?.(false));
  }

  return {
    // Holding a key that is already pending replaces it: the last intent wins.
    hold(key: string, req: HeldRequest, onSent?: (ok: boolean) => void): void {
      const prev = held.get(key);
      if (prev) clearTimer(prev.timer);
      held.set(key, { req, onSent, timer: setTimer(() => release(key, false), delayMs) });
    },
    // True when the send was still pending and is now dropped; false once it has gone out.
    undo(key: string): boolean {
      const h = held.get(key);
      if (!h) return false;
      clearTimer(h.timer);
      held.delete(key);
      return true;
    },
    // The page is going away: send everything now, with keepalive so it survives the unload.
    flushAll(): void {
      for (const key of [...held.keys()]) release(key, true);
    },
    pending(): string[] {
      return [...held.keys()];
    },
  };
}
