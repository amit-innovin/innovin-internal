"use client";
// The interaction lab (board: docs/design/m3/interactive/Main.dc.html), built from the real
// primitives against /api/lab. Sample people and snacks; nothing here touches real data.
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Avatar, Button, Card } from "@/components/m3";
import { celebrate } from "@/components/m3/celebrate";
import { RollingNumber } from "@/components/m3/rolling-number";
import { Sheet } from "@/components/m3/sheet";
import { useHeldSend, useInstantAction } from "@/lib/actions";
import { celebrateOnce } from "@/lib/celebrate";
import { fetchJSON } from "@/lib/fetcher";
import { todayIST } from "@/lib/time";

type LabRecord = { method: string; json: Record<string, unknown>; at: string };

const SNACKS = [
  { id: "samosa", name: "Samosa", color: "#E7A33E" },
  { id: "banana-chips", name: "Banana chips", color: "#E9D36A" },
  { id: "fruit-bowl", name: "Fruit bowl", color: "#E2605A" },
] as const;
const snackName = (id: string | null) => SNACKS.find((s) => s.id === id)?.name ?? "";

const PICK_KEY = ["lab", "pick"];
const WAVE_KEY = ["lab", "wave"];
const records = () => fetchJSON<LabRecord[]>("/api/lab");
// The lab's state is whatever it last saw on the server; nothing refetches behind a held send.
const labQuery = { staleTime: Infinity, refetchOnWindowFocus: false } as const;

type Pick = { pick: string | null; prev: string | null; fail?: boolean };
type Wave = "idle" | "holding" | "sent";

function Section({ title, about, children, className }: { title: string; about: string; children?: ReactNode; className?: string }) {
  return (
    <Card className={className} style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <h2 className="m3-title">{title}</h2>
      <p className="m3-small" style={{ margin: 0 }}>{about}</p>
      {children}
    </Card>
  );
}

function InstantPicks() {
  const [failNext, setFailNext] = useState(false);
  const { data } = useQuery({
    queryKey: PICK_KEY,
    queryFn: async () => {
      const last = (await records()).findLast((r) => "pick" in r.json);
      return { pick: (last?.json.pick as string | null | undefined) ?? null };
    },
    ...labQuery,
  });
  const current = data?.pick ?? null;

  const pick = useInstantAction<Pick, { pick: string | null }>({
    feature: "snacks",
    queryKey: PICK_KEY,
    request: (v) => ({ url: "/api/lab", method: "POST", json: v.fail ? { pick: v.pick, fail: true } : { pick: v.pick } }),
    apply: (_d, v) => ({ pick: v.pick }),
    reverse: (v) => ({ pick: v.prev, prev: v.pick }),
    message: (v) => (v.pick ? `Picked ${snackName(v.pick)}` : "Pick removed"),
  });

  return (
    <Section title="Instant, with Undo" about="For actions that only affect you (snack pick, RSVP, plan a day, vote). The change shows at once and saves in the background; Undo reverses it.">
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {SNACKS.map((s) => {
          const mine = current === s.id;
          return (
            <li key={s.id} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--m3-ground)", borderRadius: 14, padding: "8px 10px" }}>
              <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 10, flex: "none", background: s.color }} />
              <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{s.name}</span>
              <Button
                variant={mine ? "filled" : "outlined"}
                aria-pressed={mine}
                onClick={() => {
                  if (mine) return;
                  pick({ pick: s.id, prev: current, ...(failNext && { fail: true }) });
                  setFailNext(false);
                }}
              >
                {mine ? "Your pick" : "Pick"}
              </Button>
            </li>
          );
        })}
      </ul>
      <label className="m3-small" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input type="checkbox" checked={failNext} onChange={(e) => setFailNext(e.target.checked)} />
        Fail next
      </label>
    </Section>
  );
}

function HeldWave() {
  const { data } = useQuery({
    queryKey: WAVE_KEY,
    queryFn: async () => ((await records()).some((r) => r.json.wave === "priya") ? "sent" : "idle") as Wave,
    ...labQuery,
  });
  const state: Wave = data ?? "idle";

  const wave = useHeldSend<{ who: string }, Wave>({
    feature: "people",
    key: (v) => `wave:${v.who}`,
    request: (v) => ({ url: "/api/lab", method: "POST", json: { wave: v.who } }),
    message: () => "Waving at Priya…",
    queryKey: WAVE_KEY,
    apply: () => "holding",
  });

  return (
    <Section title="Held until the toast goes" about="For actions that reach someone else (wave, nudge, kudos, admin decisions). Nothing is sent until the toast runs out, so Undo never pings anyone.">
      <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--m3-ground)", borderRadius: 14, padding: "8px 10px" }}>
        <Avatar name="Priya R." size={36} />
        <span style={{ flex: 1, display: "flex", flexDirection: "column", fontSize: 14, fontWeight: 600 }}>
          Priya R.
          <span className="m3-small" style={{ fontSize: 12 }}>In the office today</span>
        </span>
        <Button variant={state === "sent" ? "tonal" : "filled"} disabled={state !== "idle"} onClick={() => wave({ who: "priya" })}>
          {state === "sent" ? "Waved" : state === "holding" ? "Waving…" : "Wave"}
        </Button>
      </div>
      <p className="m3-small" aria-live="polite" style={{ margin: 0, fontWeight: 600, color: "var(--m3-success)", minHeight: 18 }}>
        {state === "sent" ? "Sent: Priya gets a notification" : state === "holding" ? "Not sent yet" : ""}
      </p>
    </Section>
  );
}

function DraggableSheet() {
  const [open, setOpen] = useState(false);
  const [viewer, setViewer] = useState(false); // a position:fixed child, like the device photo viewer
  return (
    <Section className="lab-sheet" title="Sheets you can drag" about="Every sheet: drag the handle down to close, with a button that does the same. It slides out instead of vanishing.">
      <Button variant="tonal" onClick={() => setOpen(true)}>Suggest a snack</Button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Suggest a snack">
        <h2 style={{ margin: 0, fontSize: 20, lineHeight: "28px", fontWeight: 600 }}>Suggest a snack</h2>
        {Array.from({ length: 40 }, (_, i) => (
          <p key={i} className="m3-small" style={{ margin: 0 }}>Sample snack idea {i + 1}</p>
        ))}
        <Button variant="tonal" onClick={() => setViewer(true)}>Open viewer</Button>
        {viewer && <div role="img" aria-label="Full-screen viewer" onClick={() => setViewer(false)} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#000" }} />}
        <Button variant="filled" onClick={() => setOpen(false)}>Close</Button>
      </Sheet>
    </Section>
  );
}

function RollingSteps() {
  const [steps, setSteps] = useState(0);
  return (
    <Section className="lab-roll" title="Numbers that roll" about="Counts that change in front of you roll to the new value: steps, picks, votes, Wi-Fi speed. Never leave balances, which stay calm.">
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <RollingNumber value={steps} unit="steps today" className="m3-roll" />
        <span aria-hidden="true" style={{ fontSize: 15, fontWeight: 600, color: "var(--m3-on-surface-variant, #41474D)" }}>steps today</span>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button variant="filled" onClick={() => setSteps((n) => n + 1250)}>Add 1,250</Button>
        <Button variant="outlined" onClick={() => setSteps(0)}>Reset</Button>
      </div>
    </Section>
  );
}

function CelebrateWin() {
  return (
    <Section className="lab-celebrate" title="Celebrate rare wins only" about="10K steps, a birthday, the first claim paid, all done for the day, passing someone in the league. Never on routine taps.">
      <Button variant="filled" style={{ alignSelf: "flex-start" }} onClick={(e) => { if (celebrateOnce("lab-all-done", todayIST(), localStorage)) celebrate(e.currentTarget); }}>
        All done for today
      </Button>
    </Section>
  );
}

export function LabPage() {
  return (
    <main className="m3 m3-page" style={{ margin: "0 auto", padding: "32px 18px 56px", minHeight: "100dvh", boxSizing: "border-box", background: "var(--m3-ground)", display: "flex", flexDirection: "column", gap: 20 }}>
      <h1 className="m3-h1">One interaction language for every screen</h1>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
        <InstantPicks />
        <HeldWave />
        {/* Tasks B3 and B4 fill these. */}
        <DraggableSheet />
        <RollingSteps />
        <CelebrateWin />
      </div>
    </main>
  );
}
