"use client";
// Shared pieces of the admin Speak up inbox (Messages and the Feedback board): the wide/phone
// switch, the address, search, keyboard and the confirm dialog.
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

// The two-pane board from 1100 px; below that, a list that opens one item at a time.
export function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 1100px)");
    const on = () => setWide(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return wide;
}

export type InboxView = "messages" | "feedback";
// Filters, sort and the open item live in the address, so Back and reloads keep them.
export function inboxHref(q: { view: InboxView; show?: string | null; sort?: string | null; id?: string | null }) {
  const p = new URLSearchParams();
  if (q.view === "feedback") p.set("view", "feedback");
  if (q.show && q.show !== "open") p.set("show", q.show);
  if (q.sort) p.set("sort", q.sort);
  if (q.id) p.set("id", q.id);
  const s = p.toString();
  return `/admin/speak-up${s ? `?${s}` : ""}`;
}

export const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

// Page-wide shortcuts. Skipped while a dialog is open; the handler always sees the latest render.
export function useInboxKeys(on: (e: KeyboardEvent) => void) {
  const ref = useRef(on);
  useEffect(() => { ref.current = on; });
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.isComposing || document.querySelector("dialog[open]")) return;
      ref.current(e);
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);
}

// The admin overview's "Needs you" list counts these, so refresh it once a held send lands.
export function useRefreshOverview() {
  const qc = useQueryClient();
  return () => { void qc.invalidateQueries({ queryKey: ["admin", "overview"] }); };
}

export function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="asu-search">
      <Search size={18} strokeWidth={2} aria-hidden="true" />
      <input type="search" aria-label={label} placeholder="Search" value={value} maxLength={200} onChange={(e) => onChange(e.target.value)} />
      {value && <button type="button" aria-label="Clear search" onClick={() => onChange("")}><X size={16} strokeWidth={2.2} aria-hidden="true" /></button>}
    </div>
  );
}

// A native modal dialog: focus stays inside, Esc cancels, and focus returns to the opener.
export function ConfirmDialog({ title, body, confirm, cancel = "Cancel", onCancel, onConfirm }: { title: string; body: string; confirm: string; cancel?: string; onCancel: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); back?.focus(); };
  }, []);
  return (
    <dialog ref={ref} className="asu-dialog" aria-labelledby="asu-dlg-title" aria-describedby="asu-dlg-body" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="asu-dlg-title" className="m3-title">{title}</h2>
      <p id="asu-dlg-body" className="m3-body">{body}</p>
      <div className="asu-dialog-actions">
        <button type="button" className="m3-btn m3-btn-text" autoFocus onClick={onCancel}>{cancel}</button>
        <button type="button" className="m3-btn m3a-btn-danger" onClick={onConfirm}>{confirm}</button>
      </div>
    </dialog>
  );
}

// Messages / Feedback board: the board's pill toggle on the title row.
export function ViewSwitch({ value, options, onPick }: { value: InboxView; options: [InboxView, string][]; onPick: (v: InboxView) => void }) {
  return (
    <div role="tablist" aria-label="Inbox" className="asu-views">
      {options.map(([v, text]) => <button key={v} type="button" role="tab" aria-selected={value === v} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}
