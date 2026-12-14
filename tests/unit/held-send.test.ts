import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// useHeldSend only needs a query client from React, so it runs here as a plain function with a
// real QueryClient; the toast, fetch and telemetry edges are recorded instead.
const h = vi.hoisted(() => ({
  qc: null as unknown as import("@tanstack/react-query").QueryClient,
  toasts: [] as { id: number; text: string; onUndo: () => void }[],
  dismissed: [] as (string | number)[],
  sent: [] as unknown[],
  tracked: [] as unknown[],
}));

vi.mock("@tanstack/react-query", async (orig) => ({ ...(await orig<object>()), useQueryClient: () => h.qc }));
vi.mock("@/components/m3/undo-toast", () => ({
  showUndoToast: (o: { text: string; onUndo: () => void }) => { const id = h.toasts.length + 1; h.toasts.push({ id, ...o }); return id; },
}));
vi.mock("sonner", () => ({ toast: { dismiss: (id: string | number) => h.dismissed.push(id), error: vi.fn() } }));
vi.mock("@/lib/fetcher", () => ({
  send: async (_url: string, init: { json?: unknown }) => { h.sent.push(init.json); return new Response("{}", { status: 200 }); },
  readError: async () => "error",
}));
vi.mock("@/lib/usage-client", () => ({ track: (name: string, props: unknown) => h.tracked.push({ name, props }) }));

const { useHeldSend } = await import("@/lib/actions");

type Wave = "idle" | "holding" | "sent";
const KEY = ["lab", "wave"];

function setup() {
  h.qc = new QueryClient();
  h.qc.setQueryData<Wave>(KEY, "idle");
  const invalidate = vi.spyOn(h.qc, "invalidateQueries");
  const wave = useHeldSend<{ who: string; n: number }, Wave>({
    feature: "people",
    key: (v) => `wave:${v.who}`,
    request: (v) => ({ url: "/api/lab", method: "POST", json: { wave: v.who, n: v.n } }),
    message: () => "Waving at Priya…",
    queryKey: KEY,
    apply: () => "holding",
  });
  return { wave, invalidate, data: () => h.qc.getQueryData<Wave>(KEY) };
}

describe("useHeldSend", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.toasts.length = 0; h.dismissed.length = 0; h.sent.length = 0; h.tracked.length = 0;
  });
  afterEach(() => { vi.useRealTimers(); });

  it("re-holding a pending key dismisses the first toast and Undo restores the pre-hold state", async () => {
    const { wave, invalidate, data } = setup();
    wave({ who: "priya", n: 1 });
    await vi.advanceTimersByTimeAsync(2000);
    wave({ who: "priya", n: 2 });
    expect(h.dismissed).toEqual([1]);
    expect(data()).toBe("holding");

    h.toasts[0].onUndo(); // the replaced toast no longer owns the send
    expect(h.tracked).toEqual([]);
    h.toasts[1].onUndo();
    expect(data()).toBe("idle");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: KEY });
    expect(h.tracked).toEqual([{ name: "held_send", props: { feature: "people", outcome: "undone" } }]);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.sent).toEqual([]);
  });

  it("a re-held send goes out once, with the last intent, and is tracked once", async () => {
    const { wave, invalidate } = setup();
    wave({ who: "priya", n: 1 });
    await vi.advanceTimersByTimeAsync(2000);
    wave({ who: "priya", n: 2 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.sent).toEqual([{ wave: "priya", n: 2 }]);
    expect(h.dismissed).toEqual([1, 2]);
    expect(h.tracked).toEqual([{ name: "held_send", props: { feature: "people", outcome: "sent" } }]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: KEY });
  });

  it("a live refresh while a send is held keeps the held change; after Undo, refreshes show the server again", async () => {
    const { wave, data } = setup();
    const refresh = () => h.qc.fetchQuery({ queryKey: KEY, queryFn: async () => "idle" as Wave, staleTime: 0 });
    wave({ who: "priya", n: 1 });
    await vi.advanceTimersByTimeAsync(2000);
    await refresh(); // the server hasn't heard of the wave yet
    expect(data()).toBe("holding");

    h.toasts[0].onUndo();
    expect(data()).toBe("idle");
    h.qc.setQueryData<Wave>(KEY, "sent");
    await refresh();
    expect(data()).toBe("idle");
    expect(h.sent).toEqual([]);
  });
});
