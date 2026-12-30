"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { sheetDragEnd } from "@/lib/sheet-drag";

const subscribe = () => () => {};
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const CLOSE_MS = 300;
const DRAG_FROM = 1100; // the dialog layout has no handle

// A modal sheet: slides up from the bottom on phones, a centred dialog from 1100px (or, with side, a
// panel down the right edge, as Admin Publish's Edit event board draws it).
// Portaled into document.body so sticky/scrolling panels (e.g. Admin PersonPanel) never clip it.
// Closes on Escape, a tap outside, or the handle (a Close button you can also drag down). Focus goes inside
// when it opens, stays inside on Tab, and returns on close. On close it stays mounted (data-state="closing")
// until its exit animation ends, 300 ms at most.
export function Sheet({ open, onClose, label, children, side }: { open: boolean; onClose: () => void; label: string; children: ReactNode; side?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const client = useSyncExternalStore(subscribe, () => true, () => false);
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  const closing = !open && present;

  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => setPresent(false), CLOSE_MS);
    return () => clearTimeout(t);
  }, [closing]);

  useEffect(() => {
    if (!open || !client) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onCloseRef.current();
      if (e.key !== "Tab" || !panel.current) return;
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1], at = document.activeElement;
      const inside = !!at && panel.current.contains(at) && at !== panel.current;
      if (e.shiftKey && (!inside || at === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || at === last)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [open, client]);

  // Dragging: the panel follows the finger through --sheet-dy; nothing re-renders.
  const drag = useRef<{ y0: number; last: { y: number; t: number }; v: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setDy = (dy: number) => panel.current?.style.setProperty("--sheet-dy", `${dy}px`);
  // The transform exists only while dragging or settling (it would otherwise trap position:fixed children).
  const rest = () => { clearTimeout(settleTimer.current); const el = panel.current; if (!el) return; el.removeAttribute("data-dragging"); el.removeAttribute("data-settling"); el.style.removeProperty("--sheet-dy"); };
  const settle = () => { panel.current?.setAttribute("data-settling", ""); panel.current?.removeAttribute("data-dragging"); setDy(0); settleTimer.current = setTimeout(rest, CLOSE_MS); };
  useEffect(() => { if (open) rest(); return () => clearTimeout(settleTimer.current); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (window.innerWidth >= DRAG_FROM || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    clearTimeout(settleTimer.current);
    panel.current?.removeAttribute("data-settling");
    drag.current = { y0: e.clientY, last: { y: e.clientY, t: e.timeStamp }, v: 0, moved: false };
  };
  const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current; if (!d) return;
    const dy = Math.max(0, e.clientY - d.y0);
    if (dy > 4) d.moved = true;
    const dt = e.timeStamp - d.last.t;
    if (dt > 0) d.v = (e.clientY - d.last.y) / dt;
    d.last = { y: e.clientY, t: e.timeStamp };
    if (d.moved) { panel.current?.setAttribute("data-dragging", ""); setDy(dy); }
  };
  const up = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current; drag.current = null;
    if (!d?.moved) return; // a tap: the click handler closes
    suppressClick.current = true;
    setTimeout(() => { suppressClick.current = false; }, 0);
    const dy = Math.max(0, e.clientY - d.y0);
    if (sheetDragEnd(dy, d.v, panel.current?.offsetHeight ?? 1) === "close") onCloseRef.current();
    else settle();
  };
  const cancel = () => { if (drag.current?.moved) settle(); drag.current = null; };

  if (!present || !client) return null;
  const state = closing ? "closing" : "open";
  return createPortal(
    <div className="m3 m3-sheet-wrap" data-state={state} data-side={side || undefined} onMouseDown={(e) => { if (!closing && e.target === e.currentTarget) onCloseRef.current(); }}>
      <div ref={panel} className="m3-sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} data-state={state}
        onAnimationEnd={(e) => { if (closing && e.target === e.currentTarget) setPresent(false); }}>
        <button type="button" className="m3-sheet-handle" aria-label="Close"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
          onClick={() => { if (!suppressClick.current) onCloseRef.current(); }} />
        {children}
      </div>
    </div>,
    document.body,
  );
}
