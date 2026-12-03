"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { FileLinks, spentLabel } from "@/components/claims/claims-page";
import { Sheet } from "@/components/m3/sheet";
import { rupees, STATUS_LABEL } from "@/lib/claims";
import { useAdminClaimAction, useAdminClaims, type AdminClaim } from "@/lib/queries";
import { Chips, Loading, PageHead, useMe, useSnack } from "./ui";

// Admin › Claims: review a claim with its bill, approve or reject it (never your own), and mark
// it paid once the money's gone out. A month's approved and paid claims export as CSV.

type Filter = "review" | "approved" | "paid" | "rejected" | "all";
const IN: Record<Filter, (c: AdminClaim) => boolean> = {
  review: (c) => c.status === "submitted", approved: (c) => c.status === "approved", paid: (c) => c.status === "paid",
  rejected: (c) => c.status === "rejected" || c.status === "withdrawn", all: () => true,
};

function Review({ c, onClose }: { c: AdminClaim; onClose: () => void }) {
  const act = useAdminClaimAction();
  const snack = useSnack();
  const me = useMe();
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [paidRef, setPaidRef] = useState("");
  const own = c.email.toLowerCase() === me.toLowerCase();
  const run = (input: Parameters<typeof act.mutate>[0]) => act.mutate(input, { onSuccess: (r) => { snack(r?.message ?? "Saved"); onClose(); }, onError: (e) => snack(e.message) });
  const bill = c.files.find((f) => f.kind === "bill");
  return (
    <Sheet open onClose={onClose} label={`Claim by ${c.name}`}>
      <h2 className="m3-title" style={{ fontSize: 24 }}>{rupees(c.amountPaise)}</h2>
      <span><b>{c.name}</b> · {c.category}</span>
      <span style={{ overflowWrap: "anywhere" }}>{c.purpose}</span>
      <span className="m3-small">Spent {spentLabel(c.spentAt)} · claimed {spentLabel(c.createdAt)} · {STATUS_LABEL[c.status]}</span>
      {c.decidedBy && <span className="m3-small">{c.status === "rejected" ? "Rejected" : "Approved"} by {c.decidedBy}{c.reason ? ` · ${c.reason}` : ""}</span>}
      {c.status === "paid" && <span className="m3-small">Paid by {c.paidBy}{c.paidRef ? ` · Ref ${c.paidRef}` : ""}</span>}
      {bill && bill.mime.startsWith("image/") && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/claims/file?id=${encodeURIComponent(bill.id)}`} alt={`Bill for ${rupees(c.amountPaise)}`} style={{ width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 12, background: "#F1F3F7" }} />
      )}
      <FileLinks files={c.files} />
      {own && c.status === "submitted" && <p className="m3-small" style={{ margin: 0 }}>This is your own claim, so another admin decides it.</p>}
      {!own && c.status === "submitted" && (rejecting ? (
        <div className="m3-stack" style={{ gap: 8 }}>
          <label htmlFor="cl-reason" className="m3a-lbl">Why is it rejected?</label>
          <input id="cl-reason" className="m3a-field" maxLength={200} placeholder="No bill for the return trip" value={reason} onChange={(e) => setReason(e.target.value)} />
          <span style={{ display: "flex", gap: 8 }}>
            <button type="button" className="m3-btn m3-btn-filled" disabled={!reason.trim() || act.isPending} onClick={() => run({ action: "reject", id: c.id, reason: reason.trim() })}>Reject</button>
            <button type="button" className="m3-btn m3-btn-text" onClick={() => setRejecting(false)}>Cancel</button>
          </span>
        </div>
      ) : (
        <span style={{ display: "flex", gap: 8 }}>
          <button type="button" className="m3-btn m3-btn-filled" disabled={act.isPending} onClick={() => run({ action: "approve", id: c.id })}>Approve</button>
          <button type="button" className="m3-btn m3-btn-outlined" onClick={() => setRejecting(true)}>Reject…</button>
        </span>
      ))}
      {!own && c.status === "approved" && (
        <div className="m3-stack" style={{ gap: 8 }}>
          <label htmlFor="cl-ref" className="m3a-lbl">Payment reference (optional)</label>
          <input id="cl-ref" className="m3a-field" maxLength={80} placeholder="UTR or UPI reference" value={paidRef} onChange={(e) => setPaidRef(e.target.value)} />
          <button type="button" className="m3-btn m3-btn-filled" style={{ alignSelf: "flex-start" }} disabled={act.isPending} onClick={() => run({ action: "paid", id: c.id, paidRef: paidRef.trim() })}>Mark paid</button>
        </div>
      )}
    </Sheet>
  );
}

export function ClaimsAdmin() {
  const q = useAdminClaims();
  const [filter, setFilter] = useState<Filter>("review");
  const [open, setOpen] = useState<string | null>(null);
  const [month, setMonth] = useState(new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 7));
  const head = <PageHead title="Claims" eyebrow="Admin · Reimbursements" />;
  if (!q.data) return <>{head}<Loading what="claims" error={q.error} onRetry={() => q.refetch()} /></>;
  const list = q.data.filter(IN[filter]);
  const count = (f: Filter) => q.data!.filter(IN[f]).length;
  const current = q.data.find((c) => c.id === open);
  return (
    <>
      {head}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <Chips label="Show" value={filter} onPick={setFilter} options={[["review", `To review · ${count("review")}`], ["approved", `To pay · ${count("approved")}`], ["paid", "Paid"], ["rejected", "Rejected"], ["all", "All"]]} />
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <label htmlFor="cl-month" className="sr-only">Month to export</label>
          <input id="cl-month" type="month" className="m3a-field" style={{ width: 160, height: 40 }} value={month} onChange={(e) => setMonth(e.target.value)} />
          <a href={`/api/admin/claims?format=csv&month=${month}`} className="m3-btn m3-btn-outlined" style={{ height: 40 }}><Download size={16} aria-hidden="true" />Export CSV</a>
        </span>
      </div>
      <section aria-label="Claims" className="m3a-card m3a-flush" style={{ gap: 0 }}>
        {list.length === 0 ? <p className="m3-body" style={{ margin: 0, padding: 20 }}>{filter === "review" ? "Nothing to review." : "No claims here."}</p> : (
          <ul className="m3a-list">
            {list.map((c) => (
              <li key={c.id} style={{ display: "flex", alignItems: "center", gap: 14, minHeight: 64, padding: "10px 20px", boxSizing: "border-box", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{rupees(c.amountPaise)} · {c.name}</div>
                  <div className="m3-small" style={{ overflowWrap: "anywhere" }}>{c.category} · {c.purpose} · {spentLabel(c.spentAt)}</div>
                </div>
                <span className="m3-small" style={{ fontWeight: 600 }}>{STATUS_LABEL[c.status]}</span>
                <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Open ${rupees(c.amountPaise)} claim by ${c.name}`} onClick={() => setOpen(c.id)}>Open</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {current && <Review key={current.id} c={current} onClose={() => setOpen(null)} />}
    </>
  );
}
