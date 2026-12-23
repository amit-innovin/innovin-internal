"use client";
import { claimSteps, dayLabel, MEMBER_LABEL, STATUS_LABEL } from "@/lib/claims";
import type { ClaimStatus } from "@/lib/types";
import type { Claim, ClaimFile } from "@/lib/queries";

// Pieces shared by the member page and Admin › Claims (boards ClaimsPhone/ClaimsDesktop/AdminClaims).

const TONE: Record<ClaimStatus, [string, string]> = {
  submitted: ["#FFDDB0", "#4A2800"], approved: ["#CAE6FF", "#001E30"], paid: ["#CDEBD6", "#0B3D1F"],
  rejected: ["#FFDAD6", "#410002"], withdrawn: ["#EBEEF4", "#41474D"],
};

export const fileUrl = (f: ClaimFile) => `/api/claims/file?id=${encodeURIComponent(f.id)}`;
export const billOf = (c: Pick<Claim, "files">) => c.files.find((f) => f.kind === "bill") ?? null;
const kb = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);
export const fileLine = (f: ClaimFile) => `${f.mime === "application/pdf" ? "PDF" : "Photo"} · ${kb(f.size)}`;

// The status as a small tag: the member's words by default, the admin board's with `admin`.
export function StatusTag({ status, admin, big }: { status: ClaimStatus; admin?: boolean; big?: boolean }) {
  const [bg, fg] = TONE[status];
  return <span className={big ? "cl-tag cl-tag-big" : "cl-tag"} style={{ background: bg, color: fg }}>{(admin ? STATUS_LABEL : MEMBER_LABEL)[status]}</span>;
}

// Sent → Approved → Paid, or Sent → Not approved, each with its day.
export function Timeline({ c, big }: { c: Claim; big?: boolean }) {
  const steps = claimSteps(c);
  return (
    <ol className={big ? "cl-steps cl-steps-big" : "cl-steps"} aria-label="Progress">
      {steps.map((s, i) => {
        const done = s.state === "done", no = s.state === "no";
        const next = steps[i + 1];
        return (
          <li key={s.label} className="cl-step" data-state={s.state}>
            <span className="cl-step-dot" aria-hidden="true">{big ? (no ? "✕" : done ? "✓" : "") : ""}</span>
            <span className="cl-step-label">{s.label}<span className="sr-only">{done ? ", done" : no ? "" : ", not yet"}</span></span>
            <span className="cl-step-when">{s.at ? dayLabel(s.at) : big && !done && !no ? "Not yet" : ""}</span>
            {next && <span className="cl-step-line" aria-hidden="true" data-on={done && next.state === "done" ? "" : undefined} />}
          </li>
        );
      })}
    </ol>
  );
}

// "Bill" and "Payment proof" links (open in a new tab; owner or admin only, checked by the route),
// worded as each board draws them: "Bill" on phone cards, "Bill ↗" on desktop, "📎 Bill" for admins.
export function FileLinks({ files, small, look = "plain" }: { files: ClaimFile[]; small?: boolean; look?: "plain" | "arrow" | "clip" }) {
  return (
    <>
      {files.map((f) => (
        <a key={f.id} href={fileUrl(f)} target="_blank" rel="noreferrer" className="m3-btn m3-btn-tonal" style={small ? { height: 32, padding: "0 12px", fontSize: 13 } : undefined}>
          {look === "clip" && <span aria-hidden="true">📎</span>}{f.kind === "bill" ? "Bill" : "Payment proof"}{look === "arrow" && <span aria-hidden="true">↗</span>}
        </a>
      ))}
    </>
  );
}

// The bill itself: a photo shows; a PDF is only linked, never embedded.
export function BillPreview({ c, label, zoom = 1, onToggleZoom, height }: { c: Claim; label: string; zoom?: number; onToggleZoom?: () => void; height?: number }) {
  const bill = billOf(c);
  if (!bill) return <div className="cl-bill cl-bill-pdf">No bill attached</div>;
  if (bill.mime === "application/pdf") return (
    <div className="cl-bill cl-bill-pdf" style={height ? { minHeight: Math.min(height, 140) } : undefined}>
      <span aria-hidden="true" style={{ fontSize: 34 }}>📄</span>
      <span>PDF bill · {kb(bill.size)}</span>
      <a href={fileUrl(bill)} target="_blank" rel="noreferrer" className="m3-btn m3-btn-tonal" style={{ height: 34 }}>Open the PDF</a>
    </div>
  );
  return (
    <div className="cl-bill" style={height ? { height } : undefined} data-zoomed={zoom > 1 ? "" : undefined}
      onClick={onToggleZoom} role={onToggleZoom ? "button" : undefined} tabIndex={onToggleZoom ? 0 : undefined}
      aria-label={onToggleZoom ? (zoom > 1 ? "Fit the bill" : "Zoom in on the bill") : undefined}
      onKeyDown={onToggleZoom ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggleZoom(); } } : undefined}>
      <img src={fileUrl(bill)} alt={label} style={{ width: `${zoom * 100}%` }} />
    </div>
  );
}
