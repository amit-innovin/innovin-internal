"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Receipt } from "lucide-react";
import { QueryState } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { useWide } from "@/components/admin-app/inbox";
import { useHeldSend } from "@/lib/actions";
import { dayLabel, istDay, memberTotals, rupees } from "@/lib/claims";
import { useClaims, type Claim, type Claims } from "@/lib/queries";
import { BillPreview, billOf, fileLine, FileLinks, fileUrl, StatusTag, Timeline } from "./claim-ui";
import { draftFrom, emptyDraft, NewClaim, type Draft } from "./new-claim";

// Reimbursements (boards ClaimsPhone/ClaimsDesktop): claim what you spent for work with the bill;
// any admin approves it and marks it paid (the money itself moves outside the app).
// Phones: cards with their progress. Desktop: the list on the left, the picked claim and its bill
// on the right. The filter and the open claim live in the address. A withdrawn claim leaves the
// list, as on the boards (admins still see it, under Rejected).

type Show = "all" | "waiting" | "paid" | "rejected";
const SHOWS: [Show, string][] = [["all", "All"], ["waiting", "Waiting"], ["paid", "Paid"], ["rejected", "Not approved"]];
const IN: Record<Show, (c: Claim) => boolean> = {
  all: () => true, waiting: (c) => c.status === "submitted" || c.status === "approved", paid: (c) => c.status === "paid", rejected: (c) => c.status === "rejected",
};
const shown = (c: Claim) => c.status !== "withdrawn";
const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", month: "long" });
const plural = (n: number) => `${n} claim${n === 1 ? "" : "s"}`;

// Held 5 s with Undo. `reopen` brings the claim back into view when Undo is pressed, or when the
// send fails because an admin decided it first.
function useWithdraw(reopen: (c: Claim) => void) {
  return useHeldSend<Claim, Claims>({
    feature: "claims",
    key: (c) => `claim-withdraw-${c.id}`,
    request: (c) => ({ url: "/api/claims", method: "POST", json: { action: "withdraw", id: c.id } }),
    message: () => "Claim withdrawn",
    queryKey: ["claims"],
    apply: (d, c) => d && { ...d, claims: d.claims.map((x) => (x.id === c.id ? { ...x, status: "withdrawn", updatedAt: new Date().toISOString() } : x)) },
    onUndo: reopen,
    onFailed: reopen,
  });
}

function Actions({ c, onAgain, withdraw, small }: { c: Claim; onAgain: (c: Claim) => void; withdraw: (c: Claim) => void; small?: boolean }) {
  const size = small ? { height: 32, padding: "0 12px", fontSize: 13 } : undefined;
  return (
    <span className="cl-actions">
      <FileLinks files={c.files} small={small} look={small ? "plain" : "arrow"} />
      {c.status === "submitted" && <button type="button" className={small ? "m3-btn m3-btn-text" : "m3-btn m3-btn-outlined"} style={size} onClick={() => withdraw(c)}>Withdraw</button>}
      {c.status === "rejected" && <button type="button" className={small ? "m3-btn m3-btn-text" : "m3-btn m3-btn-filled"} style={size} onClick={() => onAgain(c)}>Claim again with a fix</button>}
    </span>
  );
}

const Reason = ({ c }: { c: Claim }) => (c.status === "rejected" && c.reason ? <p className="cl-reason"><b>Reason:</b> {c.reason}</p> : null);

// Phone: one card per claim, with its progress and what you can do.
function ClaimCard({ c, hl, onAgain, withdraw }: { c: Claim; hl: boolean; onAgain: (c: Claim) => void; withdraw: (c: Claim) => void }) {
  return (
    <li id={`claim-${c.id}`} className="cl-card" data-hl={hl ? "" : undefined} aria-label={`${rupees(c.amountPaise)} · ${c.purpose}`}>
      <div className="cl-card-top">
        <span className="cl-thumb" data-status={c.status} aria-hidden="true">🧾</span>
        <span className="cl-card-text">
          <b className="cl-amt">{rupees(c.amountPaise)}</b>
          <span className="cl-purpose">{c.purpose}</span>
          <span className="m3-small">{c.category} · {dayLabel(c.spentAt)}</span>
        </span>
        <StatusTag status={c.status} />
      </div>
      <Timeline c={c} />
      <Reason c={c} />
      {c.status === "paid" && c.paidRef && <span className="m3-small">Ref {c.paidRef}</span>}
      <Actions c={c} onAgain={onAgain} withdraw={withdraw} small />
    </li>
  );
}

// Desktop: the picked claim, its progress and its bill.
function ClaimDetail({ c, onAgain, withdraw }: { c: Claim; onAgain: (c: Claim) => void; withdraw: (c: Claim) => void }) {
  const bill = billOf(c);
  return (
    <article className="cl-detail" aria-label={`Claim ${rupees(c.amountPaise)}`}>
      <div className="cl-detail-head">
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <b className="cl-detail-amt">{rupees(c.amountPaise)}</b>
          <span className="cl-detail-purpose">{c.purpose}</span>
          <span className="m3-small">{c.category} · {dayLabel(c.spentAt)}</span>
        </span>
        <StatusTag status={c.status} big />
      </div>
      <Timeline c={c} big />
      <Reason c={c} />
      <div className="cl-detail-grid">
        {bill && bill.mime !== "application/pdf"
          ? <a href={fileUrl(bill)} target="_blank" rel="noreferrer" title="Open the bill full size" className="cl-detail-bill"><BillPreview c={c} label={`Bill for ${rupees(c.amountPaise)}`} height={260} /><span className="cl-bill-size">{fileLine(bill)}</span></a>
          : <BillPreview c={c} label={`Bill for ${rupees(c.amountPaise)}`} height={260} />}
        <div className="cl-facts">
          <div><span>For</span><b>{c.category}</b></div>
          <div><span>Spent on</span><b>{dayLabel(c.spentAt)}</b></div>
          {bill && <div><span>Bill</span><b>{fileLine(bill)}</b></div>}
          {c.status === "paid" && <div><span>Paid</span><b>{c.paidAt ? dayLabel(c.paidAt) : ""}{c.paidRef ? ` · Ref ${c.paidRef}` : ""}</b></div>}
          <Actions c={c} onAgain={onAgain} withdraw={withdraw} />
          {c.status === "submitted" && <span className="m3-small">You can withdraw it until an admin decides.</span>}
        </div>
      </div>
    </article>
  );
}

export function ClaimsPage() {
  const q = useClaims();
  const params = useSearchParams();
  const router = useRouter();
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const show = SHOWS.find(([k]) => k === params.get("show"))?.[0] ?? "all";
  const asked = params.get("claim");
  const data = q.data;

  // From the live address, so a late callback (Undo) never brings back an old filter.
  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    router.replace(`/claims${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  const month = istDay(new Date().toISOString()).slice(0, 7);
  const totals = useMemo(() => memberTotals(data?.claims ?? [], month), [data, month]);
  const visible = useMemo(() => (data?.claims ?? []).filter(shown), [data]);
  const list = useMemo(() => visible.filter(IN[show]), [visible, show]);
  const selected = list.find((c) => c.id === asked) ?? list[0] ?? null;

  // A link to a claim that isn't in the list (withdrawn, or not yours): show the list, drop the link.
  const leaving = useRef<string | null>(null); // the claim just withdrawn: the move below handles it
  const stale = !!asked && !!data && asked !== leaving.current && !list.some((c) => c.id === asked);
  useEffect(() => { if (stale) setParams({ claim: null }); }, [stale]);

  // Withdrawing the open claim opens the one beside it; Undo opens it again.
  const reopen = (c: Claim) => { leaving.current = null; setParams({ claim: c.id }); };
  const held = useWithdraw(reopen);
  const withdraw = (c: Claim) => {
    const i = list.findIndex((x) => x.id === c.id);
    const next = list[i + 1] ?? list[i - 1] ?? null;
    leaving.current = c.id;
    held(c);
    if (selected?.id === c.id || asked === c.id) setParams({ claim: wide ? next?.id ?? null : null });
  };

  // A link to one claim (from the bell, or the one just sent): on a phone, bring its card into view
  // once, not again on every refetch.
  const [hl, setHl] = useState<string | null>(null);
  const shownRef = useRef<string | null>(null);
  const ready = !!data;
  useEffect(() => {
    if (wide || !asked || !ready || shownRef.current === asked) return;
    const el = document.getElementById(`claim-${asked}`);
    if (!el) return;
    shownRef.current = asked;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setHl(asked);
    const t = setTimeout(() => setHl(null), 2400);
    return () => clearTimeout(t);
  }, [wide, asked, ready]);

  const startNew = () => setOpen(true);
  const again = (c: Claim) => { setDraft(draftFrom(c)); setOpen(true); };

  return (
    <div className="m3 m3-page m3-today cl-page">
      <PageHead eyebrow="Money back" title="Reimbursements" back="/browse"
        actions={<button type="button" className="m3-btn m3-btn-filled cl-new-btn cl-wide-only" onClick={startNew}>＋ New claim</button>} />
      {!data ? <QueryState error={q.error} onRetry={() => q.refetch()} what="your claims" /> : visible.length === 0 ? (
        <section className="cl-empty">
          <span className="m3-icon m3-tone-primary" aria-hidden="true"><Receipt size={22} /></span>
          <b>No claims yet</b>
          <span className="m3-small">Spent on something for work? Claim it with the bill.</span>
          <button type="button" className="m3-btn m3-btn-filled" onClick={startNew}>New claim</button>
        </section>
      ) : (
        <div className="cl-layout">
          <div className="cl-left">
            <section className="cl-totals" aria-label="Totals">
              <div className="cl-total cl-total-wait"><span>Waiting</span><b>{rupees(totals.waiting.paise)}</b><span className="m3-small">{plural(totals.waiting.n)}</span></div>
              <div className="cl-total cl-total-paid"><span>Paid in {monthName(month)}</span><b>{rupees(totals.paid.paise)}</b><span className="m3-small">{plural(totals.paid.n)}</span></div>
            </section>
            <div className="cl-chips" role="group" aria-label="Show">
              {SHOWS.map(([k, label]) => <button key={k} type="button" className="cl-chip" aria-pressed={show === k} onClick={() => setParams({ show: k === "all" ? null : k, claim: null })}>{label}</button>)}
            </div>
            {list.length === 0 ? <p className="cl-none">No claims here.</p> : wide ? (
              <div className="cl-rows" role="list" aria-label="Your claims">
                {list.map((c) => (
                  <button key={c.id} type="button" role="listitem" className="cl-row" aria-current={selected?.id === c.id ? "true" : undefined}
                    aria-label={`${rupees(c.amountPaise)} · ${c.purpose}`} onClick={() => setParams({ claim: c.id })}>
                    <span className="cl-thumb cl-thumb-sm" data-status={c.status} aria-hidden="true">🧾</span>
                    <span className="cl-row-text"><span className="cl-row-purpose">{c.purpose}</span><span className="m3-small">{c.category} · {dayLabel(c.spentAt)}</span></span>
                    <span className="cl-row-end"><b>{rupees(c.amountPaise)}</b><StatusTag status={c.status} /></span>
                    <ChevronRight size={18} aria-hidden="true" className="cl-chev" />
                  </button>
                ))}
              </div>
            ) : (
              <ul className="cl-cards" aria-label="Your claims">
                {list.map((c) => <ClaimCard key={c.id} c={c} hl={hl === c.id} onAgain={again} withdraw={withdraw} />)}
              </ul>
            )}
          </div>
          {wide && (
            <div className="cl-right">
              {selected ? <ClaimDetail key={selected.id} c={selected} onAgain={again} withdraw={withdraw} /> : <div className="cl-hint">Pick a claim to see it here.</div>}
            </div>
          )}
        </div>
      )}
      {!wide && visible.length > 0 && <button type="button" className="cl-fab" onClick={startNew}>📷 New claim</button>}
      {open && data && (
        <NewClaim categories={data.categories} mine={data.claims} draft={draft} setDraft={setDraft} onClose={() => setOpen(false)}
          onSent={(id) => { setOpen(false); setDraft(emptyDraft()); setParams({ show: null, claim: id }); }} />
      )}
    </div>
  );
}
