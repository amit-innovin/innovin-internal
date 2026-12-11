"use client";
import { toast } from "sonner";

// The one Undo toast. Instant actions show it after the write lands; held sends show it with
// `heldMs`, and the bar drains for exactly as long as the send is held.
export function showUndoToast(o: { text: string; heldMs?: number; onUndo: () => void }): string | number {
  return toast(
    <>
      {o.text}
      {o.heldMs !== undefined && <span className="m3-undo-drain" aria-hidden="true" style={{ animationDuration: `${o.heldMs}ms` }} />}
    </>,
    {
      ...(o.heldMs !== undefined && { duration: o.heldMs }),
      action: { label: "Undo", onClick: () => o.onUndo() },
    },
  );
}
