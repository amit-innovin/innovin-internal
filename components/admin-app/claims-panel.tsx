"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { BillPreview, billOf, FileLinks, StatusTag } from "@/components/claims/claim-ui";
import { dayLabel, rupees, STATUS_LABEL } from "@/lib/claims";
import type { AdminClaim } from "@/lib/queries";
import { timeAMPM } from "./ui";

// Admin › Claims side panel (board AdminClaims): one claim with its bill, and the decision.
// Every decision goes through ClaimConfirm first; nothing here sends on its own.

const ZOOMS = [1, 1.5, 2, 3];
const QUICK_REASONS = ["No bill attached for this", "Already claimed", "Personal, not work"];
const first = (name: string) => name.split(/\s+/)[0];

export type Ask =
  | { kind: "approve"; claims: AdminClaim[] }
  | { kind: "reject"; claims: [AdminClaim]; reason: string }
  | { kind: "paid"; claims: AdminClaim[]; ref: string };

export function ClaimPanel({ c, pos, total, repeat, month, onPrev, onNext, onClose, onOpen, onAsk, own, rejecting, setRejecting }: {
  c: AdminClaim; pos: number; total: number; repeat: AdminClaim | null;
  month: { label: string; total: number; n: number; paid: number } | null;
  onPrev: () => void; onNext: () => void; onClose: () => void; onOpen: (id: string) => void; onAsk: (a: Ask) => void;
  own: boolean; rejecting: boolean; setRejecting: (on: boolean) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [reason, setReason] = useState("");
  const [ref, setRef] = useState("");
  const reasonRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (rejecting) reasonRef.current?.focus(); }, [rejecting]);
  const bill = billOf(c);
  const isPhoto = !!bill && bill.mime !== "application/pdf";
  const canDecide = c.status === "submitted" && !own;
  const canPay = c.status === "approved" && !own;
  const askReject = () => { if (reason.trim()) onAsk({ kind: "reject", claims: [c], reason: reason.trim() }); };

  return (
    <aside className="m3a-panel cl-panel" aria-label={`Claim by ${c.name}`}>
      <div className="m3a-panel-body" style={{ gap: 12 }}>
        <div className="cl-panel-nav">
          <button type="button" className="cl-icon-btn" aria-label="Previous claim" onClick={onPrev} disabled={pos <= 1}><ChevronLeft size={18} aria-hidden="true" /></button>
          <span className="m3-small cl-num">{pos ? `${pos} of ${total}` : "–"}</span>
          <button type="button" className="cl-icon-btn" aria-label="Next claim" onClick={onNext} disabled={!pos || pos >= total}><ChevronRight size={18} aria-hidden="true" /></button>
          <span style={{ flex: 1 }} />
          <button type="button" className="cl-icon-btn cl-close" aria-label="Close" onClick={onClose}><X size={18} aria-hidden="true" /></button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <b className="cl-panel-amt">{rupees(c.amountPaise)}</b><span style={{ flex: 1 }} /><StatusTag status={c.status} admin />
        </div>
        <span style={{ fontSize: 15 }}><b>{c.name}</b> · {c.category}</span>
        <span style={{ fontSize: 15, lineHeight: "22px", overflowWrap: "anywhere" }}>{c.purpose}</span>
        <span className="m3-small">Spent {dayLabel(c.spentAt)} · claimed {dayLabel(c.createdAt)}, {timeAMPM(c.createdAt)} · {STATUS_LABEL[c.status]}</span>
        {c.decidedBy && (c.status === "approved" || c.status === "paid" || c.status === "rejected") && (
          <span className="m3-small" style={{ color: "var(--m3-on-surface)" }}>{c.status === "rejected" ? "Rejected" : "Approved"} by {c.decidedBy}{c.reason ? ` · ${c.reason}` : ""}</span>
        )}
        {c.status === "paid" && <span className="m3-small" style={{ color: "var(--m3-on-surface)" }}>Paid by {c.paidBy}{c.paidRef ? ` · Ref ${c.paidRef}` : ""}</span>}

        {repeat && (
          <div className="cl-repeat" role="note">
            <span aria-hidden="true">⚠️</span>
            <span style={{ flex: 1 }}>Possible repeat: {first(c.name)} also claimed {rupees(repeat.amountPaise)} for {dayLabel(repeat.spentAt)} ({repeat.purpose}, {STATUS_LABEL[repeat.status]}). Check it isn't the same bill.</span>
            <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 30, padding: "0 10px" }} onClick={() => onOpen(repeat.id)}>Open it</button>
          </div>
        )}

        <div className="cl-viewer">
          <div className="cl-viewer-bar">
            <b>{bill ? (isPhoto ? "Bill photo" : "bill.pdf") : "No bill"}</b>
            {isPhoto && (
              <span className="cl-zoom">
                <button type="button" aria-label="Zoom out" disabled={zoom === ZOOMS[0]} onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])}>−</button>
                <span className="m3-small cl-num" aria-live="polite">{Math.round(zoom * 100)}%</span>
                <button type="button" aria-label="Zoom in" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])}>+</button>
                <button type="button" className="cl-fit" onClick={() => setZoom(1)}>Fit</button>
              </span>
            )}
          </div>
          <BillPreview c={c} label={`Bill for ${rupees(c.amountPaise)}`} zoom={zoom} height={isPhoto ? 300 : undefined} onToggleZoom={isPhoto ? () => setZoom(zoom > 1 ? 1 : 2) : undefined} />
        </div>
        <span className="cl-actions"><FileLinks files={c.files} small look="arrow" /><span className="m3-small">Opens in a new tab, owner or admin only</span></span>

        {month && month.n > 0 && <div className="cl-month"><span aria-hidden="true">👤</span><span>{first(c.name)} in {month.label}: {rupees(month.total)} across {month.n} claim{month.n === 1 ? "" : "s"}{month.paid ? ` · ${rupees(month.paid)} paid` : ""}</span></div>}

        {own && c.status === "submitted" && <p className="cl-own">This is your own claim, so another admin decides it.</p>}
        {canDecide && (
          <div className="cl-decide">
            {!rejecting ? (
              <span style={{ display: "flex", gap: 8 }}>
                <button type="button" className="m3-btn m3-btn-filled" style={{ flex: 1, height: 42 }} onClick={() => onAsk({ kind: "approve", claims: [c] })}>Approve <kbd className="cl-kbd">A</kbd></button>
                <button type="button" className="m3-btn m3-btn-outlined cl-reject-btn" style={{ height: 42 }} onClick={() => setRejecting(true)}>Reject… <kbd className="cl-kbd">R</kbd></button>
              </span>
            ) : (
              <>
                <label htmlFor="cl-reason" className="m3a-lbl">Why is it rejected?</label>
                <input id="cl-reason" ref={reasonRef} className="m3a-field" maxLength={200} placeholder="No bill for the return trip" value={reason}
                  onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); askReject(); } if (e.key === "Escape") { e.stopPropagation(); setRejecting(false); } }} />
                <span className="cl-chips">{QUICK_REASONS.map((r) => <button key={r} type="button" className="cl-chip cl-chip-sm" onClick={() => setReason(r)}>{r}</button>)}</span>
                <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button type="button" className="m3-btn m3a-btn-danger" disabled={!reason.trim()} onClick={askReject}>Reject</button>
                  <button type="button" className="m3-btn m3-btn-text" onClick={() => { setRejecting(false); setReason(""); }}>Cancel</button>
                  <span style={{ flex: 1 }} /><span className="m3-small cl-num">{reason.length} / 200</span>
                </span>
              </>
            )}
          </div>
        )}
        {canPay && (
          <div className="cl-decide">
            <label htmlFor="cl-ref" className="m3a-lbl">Payment reference (optional)</label>
            <input id="cl-ref" className="m3a-field" maxLength={80} placeholder="UTR or UPI reference" value={ref} onChange={(e) => setRef(e.target.value)} />
            <button type="button" className="m3-btn m3-btn-filled" style={{ alignSelf: "flex-start", height: 42 }} onClick={() => onAsk({ kind: "paid", claims: [c], ref: ref.trim() })}>Mark paid</button>
          </div>
        )}
      </div>
    </aside>
  );
}

// "Approve ₹1,240 for Rahul K.?" and the like: what the person will see, the claims for a bulk
// action, any possible repeats, and that a decision is final. Focus starts on the confirm button,
// so Enter confirms and Esc cancels.
export function ClaimConfirm({ ask, repeats, busy, onCancel, onConfirm }: {
  ask: Ask; repeats: Map<string, AdminClaim>; busy: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (d && !d.open) d.showModal();
    go.current?.focus();
    return () => { if (d?.open) d.close(); back?.focus(); };
  }, []);
  const n = ask.claims.length, one = ask.claims[0];
  const sum = rupees(ask.claims.reduce((a, c) => a + c.amountPaise, 0));
  let title = "", body = "", button = "";
  if (ask.kind === "approve") {
    title = n === 1 ? `Approve ${sum} for ${one.name}?` : `Approve ${n} claims · ${sum}?`;
    body = n === 1 ? `${first(one.name)} sees “Approved · to be paid”, and it moves to To pay.` : "Each person sees “Approved · to be paid”, and the claims move to To pay.";
    button = n === 1 ? "Approve" : `Approve ${n}`;
  } else if (ask.kind === "reject") {
    title = `Reject ${sum} for ${one.name}?`;
    body = `${first(one.name)} sees it as Rejected with your reason: “${ask.reason}”`;
    button = "Reject";
  } else {
    title = n === 1 ? `Mark ${sum} paid for ${one.name}?` : `Mark ${sum} paid · ${n} claims?`;
    body = `${ask.ref ? `Reference ${ask.ref}${n > 1 ? ` on all ${n}` : ""}. ` : "No payment reference. "}${n === 1 ? `${first(one.name)} sees Paid.` : "Each person sees Paid."} The money itself moves outside the app.`;
    button = n === 1 ? "Mark paid" : `Mark ${n} paid`;
  }
  const dups = ask.kind === "reject" ? [] : ask.claims.filter((c) => repeats.has(c.id));
  return (
    <dialog ref={ref} className="asu-dialog cl-confirm" aria-labelledby="cl-dlg-title" aria-describedby="cl-dlg-body" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="cl-dlg-title" className="m3-title cl-num">{title}</h2>
      <p id="cl-dlg-body" className="m3-body">{body}</p>
      {n > 1 && (
        <ul className="cl-confirm-list" aria-label="Claims">
          {ask.claims.map((c) => <li key={c.id}><b>{c.name}</b><span className="m3-small"> · {c.category} · {dayLabel(c.spentAt)}</span><b className="cl-num">{rupees(c.amountPaise)}</b></li>)}
        </ul>
      )}
      {dups.length > 0 && (
        <p className="cl-repeat" role="note">⚠️ {n === 1
          ? `${first(one.name)} has another ${rupees(repeats.get(one.id)!.amountPaise)} claim for ${dayLabel(repeats.get(one.id)!.spentAt)}.`
          : `Possible repeat: ${dups.map((c) => `${first(c.name)} ${rupees(c.amountPaise)} on ${dayLabel(c.spentAt)}`).join(", ")}. Check the bills first.`}</p>
      )}
      <p className="m3-small" style={{ fontWeight: 700, margin: "0 0 16px" }}>{n > 1 ? "Each claim is decided once. This can't be undone." : "A claim is decided once. This can't be undone."}</p>
      <div className="asu-dialog-actions" style={{ alignItems: "center" }}>
        <span className="m3-small cl-wide-only" style={{ flex: 1 }}>Esc cancels · Enter confirms</span>
        <button type="button" className="m3-btn m3-btn-text" onClick={onCancel}>Cancel</button>
        <button ref={go} type="button" className={ask.kind === "reject" ? "m3-btn m3a-btn-danger" : "m3-btn m3-btn-filled"} disabled={busy} onClick={onConfirm}>{busy ? "Saving…" : button}</button>
      </div>
    </dialog>
  );
}
