"use client";
// Picking today's snack, shared by the Snacks menu and Home's snack sheet. Instant (it only
// affects you): the pick shows and saves at once, and Undo puts your previous pick back.
import { useInstantAction } from "@/lib/actions";
import type { SnackRow, Snacks } from "@/lib/queries";

export type PickVars = { id: string; action: "pick" | "unpick"; backup?: string | null; name: string; prev: { mine: string | null; backup: string | null; name: string | null } };

// Moves today's pick in the cached view, so the row, bar and deal counts change at once.
export function applyPick(d: Snacks | undefined, v: PickVars): Snacks | undefined {
  if (!d) return d;
  const next = v.action === "pick" ? v.id : null;
  const old = d.today.mine;
  const shelf = d.shelf.map((x) => {
    if (!x.min) return x;
    let joined = x.joined ?? 0;
    if (x.id === old) joined -= 1;
    if (x.id === next) joined += 1;
    return { ...x, joined: Math.max(0, joined) };
  });
  return { ...d, shelf, today: { ...d.today, mine: next, backup: next ? v.backup ?? null : null } };
}

export function useSnackPick() {
  return useInstantAction<PickVars, Snacks>({
    feature: "snacks",
    queryKey: ["snacks"],
    request: (v) => ({ url: "/api/snacks", method: "PATCH", json: { id: v.id, action: v.action, ...(v.backup ? { backup: v.backup } : {}) } }),
    apply: applyPick,
    reverse: (v) => v.prev.mine
      ? { id: v.prev.mine, action: "pick", backup: v.prev.backup, name: v.prev.name ?? "", prev: { mine: null, backup: null, name: null } }
      : { id: v.id, action: "unpick", name: v.name, prev: { mine: null, backup: null, name: null } },
    message: (v) => v.action === "unpick" ? "Removed your pick" : v.backup ? `Joined ${v.name}` : v.prev.mine ? `Switched to ${v.name}` : `Picked ${v.name}`,
  });
}

// What Undo needs to know about your pick before this tap.
export const prevPick = (snacks: Snacks) => ({
  mine: snacks.today.mine,
  backup: snacks.today.backup,
  name: snacks.shelf.find((x: SnackRow) => x.id === snacks.today.mine)?.name ?? null,
});
