"use client";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

const subscribe = () => () => {};

// A modal sheet: slides up from the bottom on phones, a centred dialog from 1100px.
// Portaled into document.body so sticky/scrolling panels (e.g. Admin PersonPanel) never clip it.
// Closes on Escape or a tap outside, and puts focus inside when it opens.
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const client = useSyncExternalStore(subscribe, () => true, () => false);
  useEffect(() => {
    if (!open || !client) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [open, client]);
  if (!open || !client) return null;
  return createPortal(
    <div className="m3 m3-sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onCloseRef.current(); }}>
      <div ref={panel} className="m3-sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>{children}</div>
    </div>,
    document.body,
  );
}
