"use client";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Plus } from "lucide-react";
import { Sheet } from "@/components/m3/sheet";
import { SnackThumb } from "@/components/snacks/snack-images";
import { useInstantAction } from "@/lib/actions";
import { orderCountdown } from "@/lib/order-countdown";
import type { Snacks } from "@/lib/queries";

// Today's snack: one row (your pick or "Pick a snack", and the time left to order) that opens a
// sheet with the shelf. Picking and switching are instant, with Undo.

type PickVars = { id: string; name: string; action: "pick" | "unpick"; prev: { id: string; name: string } | null };

const pickToast = (v: PickVars) => (v.action === "pick" ? `Picked ${v.name}` : "Removed your pick");

function applyPick(data: Snacks | undefined, v: PickVars): Snacks | undefined {
  return data && { ...data, today: { ...data.today, mine: v.action === "pick" ? v.id : null } };
}

function reversePick(v: PickVars): PickVars | null {
  if (v.action === "unpick") return { id: v.id, name: v.name, action: "pick", prev: null };
  if (v.prev) return { id: v.prev.id, name: v.prev.name, action: "pick", prev: { id: v.id, name: v.name } };
  return { id: v.id, name: v.name, action: "unpick", prev: null };
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function SnackLine({ today, checkedIn, snacks }: { today: string; checkedIn: boolean; snacks: Snacks }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { shelf } = snacks;
  const t = snacks.today;
  const now = useNow(t.open);
  const left = t.open ? orderCountdown(now, `${today}T${t.orderAt}:00+05:30`) : null;
  const canPick = checkedIn && t.open && left !== null;
  const pick = useInstantAction<PickVars, Snacks>({
    feature: "today",
    queryKey: ["snacks"],
    request: (v) => ({ url: "/api/snacks", method: "PATCH", json: { id: v.id, action: v.action } }),
    apply: applyPick,
    reverse: reversePick,
    message: pickToast,
  });
  // The cutoff passed while the page was open: ask the server for the real state.
  const crossed = t.open && left === null;
  useEffect(() => { if (crossed) void qc.invalidateQueries({ queryKey: ["snacks"] }); }, [crossed, qc]);

  if (!shelf.length) return null;
  const mine = shelf.find((s) => s.id === t.mine) ?? null;
  const closedLine = t.ordered ? "Order placed" : "Picks closed";

  return (
    <>
      <button type="button" className="td-card" onClick={() => setOpen(true)}
        style={{ flexDirection: "row", alignItems: "center", gap: 12, width: "100%", textAlign: "left", border: 0, font: "inherit", color: "inherit", cursor: "pointer" }}>
        <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, flex: "none", display: "grid", placeItems: "center", overflow: "hidden", background: mine ? "var(--m3-primary-container)" : "var(--m3-secondary-container)", color: "var(--m3-on-secondary-container)" }}>
          {mine ? <SnackThumb name={mine.name} size={44} radius={14} /> : <Plus size={20} />}
        </span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span className="m3-small" style={{ fontWeight: 700 }}>Today&apos;s snack</span>
          <b style={{ fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{mine ? mine.name : "Pick a snack"}</b>
        </span>
        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", flex: "none" }}>
          {left ? (
            <><b style={{ fontSize: 14, fontVariantNumeric: "tabular-nums" }}>{left}</b><span className="m3-small">to order</span></>
          ) : (
            <span className="m3-small">{closedLine}</span>
          )}
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Today's snack">
        <div className="m3-stack" style={{ gap: 12 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 22 }}>Today&apos;s snack</h3>
            <b style={{ fontSize: 14, fontVariantNumeric: "tabular-nums", color: "var(--m3-primary)" }}>{left ? `${left} left` : closedLine}</b>
          </div>
          <span className="m3-small">₹50 a head. Nobody sees who picked what.</span>
          {!checkedIn && <span className="m3-small">Mark attendance to pick.</span>}
          <div role="group" aria-label="Pick today's snack" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {shelf.map((s) => {
              const on = t.mine === s.id;
              return (
                <button key={s.id} type="button" aria-pressed={on} disabled={!canPick}
                  onClick={() => pick(on ? { id: s.id, name: s.name, action: "unpick", prev: null } : { id: s.id, name: s.name, action: "pick", prev: mine ? { id: mine.id, name: mine.name } : null })}
                  style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 18, border: on ? "2px solid var(--m3-primary)" : "1px solid var(--m3-outline)", background: on ? "var(--m3-primary-container)" : "transparent", font: "inherit", color: "inherit", cursor: canPick ? "pointer" : "default", opacity: canPick || on ? 1 : 0.6 }}>
                  <SnackThumb name={s.name} size={40} radius={12} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontSize: 15 }}>{s.name}</b>
                    {s.note && <span className="m3-small" style={{ display: "block" }}>{s.note}</span>}
                  </span>
                  <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 12, flex: "none", boxSizing: "border-box", border: `2px solid ${on ? "var(--m3-primary)" : "var(--m3-outline)"}`, background: on ? "var(--m3-primary)" : "transparent" }} />
                </button>
              );
            })}
          </div>
          <button type="button" className="m3-btn m3-btn-filled" onClick={() => setOpen(false)}>Done</button>
        </div>
      </Sheet>
    </>
  );
}
