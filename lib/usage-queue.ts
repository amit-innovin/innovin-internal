// Pure batching queue for telemetry events. No window access, so it unit-tests with fake timers.
import { MAX_BATCH, type UsageEventInput } from "@/lib/usage";

type Opts = {
  post(batch: UsageEventInput[], viaBeacon: boolean): void;
  maxBatch?: number;
  flushMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
};

export function createUsageQueue(o: Opts) {
  const maxBatch = o.maxBatch ?? MAX_BATCH;
  const flushMs = o.flushMs ?? 10_000;
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let items: UsageEventInput[] = [];
  let timer: unknown = null;

  function flush(viaBeacon: boolean) {
    if (timer !== null) { clearTimer(timer); timer = null; }
    if (items.length === 0) return;
    const batch = items;
    items = [];
    o.post(batch, viaBeacon);
  }

  function add(e: UsageEventInput) {
    items.push(e);
    if (items.length >= maxBatch) { flush(false); return; }
    if (timer === null) timer = setTimer(() => { timer = null; flush(false); }, flushMs);
  }

  return { add, flush, size: () => items.length };
}
