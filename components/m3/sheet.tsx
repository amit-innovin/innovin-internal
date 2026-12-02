"use client";
import { useEffect, useRef, type ReactNode } from "react";

// A modal sheet: slides up from the bottom on phones, a centred dialog from 1100px.
// Closes on Escape or a tap outside, and puts focus inside when it opens.
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="m3 m3-sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onCloseRef.current(); }}>
      <div ref={panel} className="m3-sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>{children}</div>
    </div>
  );
}
