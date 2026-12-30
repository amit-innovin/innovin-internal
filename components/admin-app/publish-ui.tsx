"use client";
// Publish's shared pieces (board: AdminPublish): the segmented control, list keys, states and name chips.
import { useRef, type RefObject } from "react";
import { isTyping, useInboxKeys } from "./inbox";

export type PubParams = { open: string | null; setOpen: (id: string | null) => void };

// The board's outlined segmented control.
export function Seg<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="pb-seg" role="tablist" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" role="tab" aria-selected={value === v} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}

// "j / k to move · Enter opens": moves focus between the list's row buttons.
export function useRowKeys(): RefObject<HTMLElement | null> {
  const list = useRef<HTMLElement>(null);
  useInboxKeys((e) => {
    if ((e.key !== "j" && e.key !== "k") || e.ctrlKey || e.metaKey || isTyping(e.target) || !list.current) return;
    const rows = [...list.current.querySelectorAll<HTMLButtonElement>("[data-row]")];
    if (!rows.length) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + (e.key === "j" ? 1 : -1)))].focus();
  });
  return list;
}

// "Fri 18 Dec" from an ISO instant, in office time.
export const istDate = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);

export function ListState({ what, loading, error, onRetry }: { what: string; loading: boolean; error: Error | null; onRetry: () => void }) {
  if (error) {
    return (
      <div className="pb-card pb-state" role="alert">
        <b>Couldn’t load {what}.</b>
        <button type="button" className="m3-btn m3-btn-outlined" onClick={onRetry}>Try again</button>
      </div>
    );
  }
  if (!loading) return null;
  return <div className="pb-card pb-state" role="status"><span className="pb-shimmer" /><span className="pb-shimmer pb-shimmer-short" /><span className="m3-small">Loading {what}…</span></div>;
}

export function Empty({ icon, text, sub }: { icon: string; text: string; sub: string }) {
  return <div className="pb-card pb-empty"><span aria-hidden="true">{icon}</span><b>{text}</b><span className="m3-small">{sub}</span></div>;
}

// Name chips (Seen / Not yet, Going / Not going / No answer).
export function People({ label, names, tone }: { label: string; names: string[]; tone: "go" | "no" | "none" }) {
  return (
    <div className="pb-ppl-col" data-tone={tone}>
      <b>{label} · {names.length}</b>
      <div className="pb-ppl-list">
        {names.map((n, i) => <span key={`${n}-${i}`} className="pb-ppl"><i aria-hidden="true">{initials(n)}</i>{n}</span>)}
      </div>
    </div>
  );
}
const initials = (name: string) => name.split(/\s+/).map((w) => w[0] ?? "").join("").replace(/\./g, "").slice(0, 2).toUpperCase();
