"use client";
// Fix a day (board: AdminPeople). One editor for the grid's popover (a bottom sheet on a phone) and
// the person panel's inline fixer: Office / Remote / Not marked, instant with Undo; a pending fix
// request to approve or decline with a note; and, in the panel only, Zoho People's word for the day.
import { useEffect, useRef, useState } from "react";
import { MODE_WORD, fixBlock, type DayKind, type ZohoWord } from "@/lib/admin-people";
import { FIX_REASON } from "./review-items";

export type Saved = "" | "saving" | "ok";
export type FixAsk = { id: string; from: "office" | "remote" | null; to: "office" | "remote"; reason: string };
type Mode = "office" | "remote" | "none";

// "Saving…" then "Saved ✓" for a write, cleared after a moment.
export function useSaved() {
  const [saved, setSaved] = useState<Record<string, Saved>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const track = async (key: string, run: () => Promise<boolean>) => {
    clearTimeout(timers.current[key]);
    setSaved((s) => ({ ...s, [key]: "saving" }));
    const ok = await run();
    setSaved((s) => ({ ...s, [key]: ok ? "ok" : "" }));
    if (ok) timers.current[key] = setTimeout(() => setSaved((s) => ({ ...s, [key]: "" })), 2000);
    return ok;
  };
  return [saved, track] as const;
}

const SEG: [Mode, string][] = [["office", "Office"], ["remote", "Remote"], ["none", "Not marked"]];

export function SavedNote({ saved }: { saved: Saved }) {
  if (!saved) return null;
  return <span className={`ap-saved${saved === "ok" ? " ap-saved-ok" : ""}`} role="status">{saved === "saving" ? "Saving…" : "Saved ✓"}</span>;
}

// What the person asked, with Approve request / Decline… (a note they see is required to decline).
export function FixRequestBox({ first, current, ask, onApprove, onDecline, head, wait, card }: {
  first: string; current: Mode | "leave"; ask: FixAsk; onApprove: () => void; onDecline: (note: string) => void; head?: React.ReactNode; wait?: string; card?: boolean;
}) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => { setDeclining(false); setNote(""); }, [ask.id]);
  const ready = note.trim().length > 0;
  return (
    <div className={card ? "ap-ask ap-ask-card" : "ap-ask"}>
      {head ?? <span className="ap-ask-line"><b>{first} asked:</b> {MODE_WORD[current]} → {MODE_WORD[ask.to]}</span>}
      <span className="ap-xs">“{FIX_REASON[ask.reason] ?? ask.reason}”{wait ? ` · ${wait}` : ""}</span>
      {declining && (
        <input className="ap-field" value={note} maxLength={200} autoFocus aria-label="Note they see (required)" placeholder="Note they see (required)"
          onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && ready) onDecline(note.trim()); }} />
      )}
      <div className="ap-acts">
        {declining ? (
          <>
            <button type="button" className="ap-btn ap-btn-sm" data-tone={ready ? "danger" : "off"} aria-disabled={!ready} onClick={() => ready && onDecline(note.trim())}>Send decline</button>
            <button type="button" className="ap-btn ap-btn-sm" data-tone="ghost" onClick={() => { setDeclining(false); setNote(""); }}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" className="ap-btn ap-btn-sm" data-tone="primary" onClick={onApprove}>Approve request</button>
            <button type="button" className="ap-btn ap-btn-sm" data-tone="decline" onClick={() => setDeclining(true)}>Decline…</button>
          </>
        )}
      </div>
    </div>
  );
}

export function DayFixer({
  title, kind, closed, saved, first, ask, zoho, onSet, onApprove, onDecline, onClose, step, closeButton = true,
}: {
  title: string; kind: DayKind; closed: string | null; saved: Saved; first: string;
  ask: FixAsk | null;
  zoho?: { word: ZohoWord; differs: boolean; onUse: (() => void) | null } | null;
  onSet: (mode: Mode) => void; onApprove: () => void; onDecline: (note: string) => void; onClose: () => void;
  step?: { prev: (() => void) | null; next: (() => void) | null };
  closeButton?: boolean; // a bottom sheet brings its own
}) {
  const block = fixBlock(kind, closed);
  const current: Mode | "leave" = kind === "office" || kind === "remote" || kind === "leave" ? kind : "none";
  return (
    <>
      <div className="ap-fx-head">
        {step && <button type="button" className="ap-btn ap-btn-sm" data-tone="soft" aria-label="Previous day" disabled={!step.prev} onClick={() => step.prev?.()}>‹</button>}
        <b className="ap-fx-title" style={step ? { textAlign: "center" } : undefined}>{title}</b>
        {step && <button type="button" className="ap-btn ap-btn-sm" data-tone="soft" aria-label="Next day" disabled={!step.next} onClick={() => step.next?.()}>›</button>}
        <SavedNote saved={saved} />
        {closeButton && <button type="button" className="ap-x" aria-label="Close" onClick={onClose}>×</button>}
      </div>
      {block ? <span className="ap-block">{block}</span> : (
        <div className="ap-seg3" role="radiogroup" aria-label={`Where was ${first}?`}>
          {SEG.map(([m, label]) => (
            <button key={m} type="button" role="radio" aria-checked={current === m} onClick={() => { if (current !== m) onSet(m); }}>
              {current === m ? `✓ ${label}` : label}
            </button>
          ))}
        </div>
      )}
      {zoho && (
        <div className="ap-zoho" data-differs={zoho.differs || undefined}>
          <span style={{ flex: 1 }}>Zoho People: {zoho.word}{zoho.differs ? ` · the app says ${MODE_WORD[current]}` : " · matches"}</span>
          {zoho.differs && zoho.onUse && !block && <button type="button" className="ap-btn ap-btn-sm" data-tone="zoho" onClick={zoho.onUse}>Use Zoho’s</button>}
        </div>
      )}
      {ask && <FixRequestBox first={first} current={current} ask={ask} onApprove={onApprove} onDecline={onDecline} />}
    </>
  );
}
