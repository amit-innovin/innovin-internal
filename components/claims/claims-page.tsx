"use client";
import { useState } from "react";
import { FileText, Plus, Receipt } from "lucide-react";
import { toast } from "sonner";
import { Button, QueryState, StatusChip } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { Sheet } from "@/components/m3/sheet";
import { rupees, STATUS_LABEL } from "@/lib/claims";
import { useClaimAction, useClaims, type Claim, type ClaimFile } from "@/lib/queries";

// Reimbursements: claim what you spent for work with the bill attached; any admin approves and
// marks it paid (the money itself moves outside the app).

const IST = "Asia/Kolkata";
export const spentLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const nowLocal = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 16);
const MAX_SIDE = 1600;

// Photos are shrunk on the device (bills stay readable); PDFs go as they are.
async function toUpload(file: File): Promise<{ name: string; dataUrl: string }> {
  const read = (blob: Blob) => new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });
  if (file.type === "application/pdf" || !file.type.startsWith("image/")) return { name: file.name, dataUrl: await read(file) };
  // A photo this browser can't decode still goes as it is if the server takes its type.
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) return { name: file.name, dataUrl: await read(file) };
    throw new Error("unreadable");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), "image/jpeg", 0.82));
  return { name: file.name.replace(/\.[^.]+$/, "") + ".jpg", dataUrl: await read(blob) };
}

export function FileLinks({ files }: { files: ClaimFile[] }) {
  return (
    <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {files.map((f) => (
        <a key={f.id} href={`/api/claims/file?id=${encodeURIComponent(f.id)}`} target="_blank" rel="noreferrer" className="m3-btn m3-btn-tonal" style={{ height: 32, padding: "0 12px", fontSize: 13 }}>
          <FileText size={14} aria-hidden="true" />{f.kind === "bill" ? "Bill" : "Payment proof"}
        </a>
      ))}
    </span>
  );
}

const tone = (s: Claim["status"]) => (s === "paid" || s === "approved" ? "success" : s === "submitted" ? "warn" : "neutral") as "success" | "warn" | "neutral";

function NewClaim({ categories, onClose }: { categories: string[]; onClose: () => void }) {
  const act = useClaimAction();
  const [category, setCategory] = useState("");
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");
  const [spentAt, setSpentAt] = useState(nowLocal());
  const [bill, setBill] = useState<File | null>(null);
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const ready = !!category && !!purpose.trim() && !!amount.trim() && !!spentAt && !!bill;
  const submit = async () => {
    if (!ready || !bill) return;
    setBusy(true);
    try {
      const input = { action: "create", category, purpose: purpose.trim(), amount, spentAt, bill: await toUpload(bill), ...(proof ? { proof: await toUpload(proof) } : {}), ...(duplicate ? { confirmDuplicate: true } : {}) };
      act.mutate(input, {
        onSuccess: () => { toast.success("Claim sent for approval"); onClose(); },
        onError: (e) => { if ((e as Error & { duplicate?: boolean }).duplicate) setDuplicate(true); toast.error(e.message); },
        onSettled: () => setBusy(false),
      });
    } catch {
      setBusy(false);
      toast.error("Couldn't read that file. Try another photo or PDF.");
    }
  };
  const label = (text: string, htmlFor: string) => <label htmlFor={htmlFor} className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>{text}</label>;
  return (
    <Sheet open onClose={onClose} label="New claim">
      <h2 className="m3-title" style={{ fontSize: 22 }}>New claim</h2>
      <div role="group" aria-label="What was it for?" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {categories.map((c) => <button key={c} type="button" className="m3a-chip" aria-pressed={category === c} style={{ minHeight: 36, padding: "0 12px" }} onClick={() => setCategory(c)}>{c}</button>)}
      </div>
      {label("Purpose", "cl-purpose")}
      <input id="cl-purpose" className="m3a-field" maxLength={200} placeholder="Cab to the client office" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <span style={{ flex: "1 1 140px", display: "flex", flexDirection: "column", gap: 4 }}>{label("Amount (₹)", "cl-amount")}
          <input id="cl-amount" className="m3a-field" inputMode="decimal" placeholder="450" value={amount} onChange={(e) => { setAmount(e.target.value); setDuplicate(false); }} /></span>
        <span style={{ flex: "1 1 200px", display: "flex", flexDirection: "column", gap: 4 }}>{label("Date and time", "cl-at")}
          <input id="cl-at" type="datetime-local" className="m3a-field" max={nowLocal()} value={spentAt} onChange={(e) => { setSpentAt(e.target.value); setDuplicate(false); }} /></span>
      </div>
      {label("Bill (photo or PDF)", "cl-bill")}
      <input id="cl-bill" type="file" accept="image/*,application/pdf" onChange={(e) => setBill(e.target.files?.[0] ?? null)} />
      {label("Payment proof (optional: UPI or bank screenshot)", "cl-proof")}
      <input id="cl-proof" type="file" accept="image/*,application/pdf" onChange={(e) => setProof(e.target.files?.[0] ?? null)} />
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button variant="text" onClick={onClose}>Cancel</Button>
        <Button disabled={!ready || busy} onClick={() => void submit()}>{duplicate ? "Send anyway" : "Send for approval"}</Button>
      </div>
    </Sheet>
  );
}

function ClaimRowView({ c }: { c: Claim }) {
  const act = useClaimAction();
  return (
    <li className="m3-card m3-stack" style={{ gap: 8 }} aria-label={`${rupees(c.amountPaise)} · ${c.purpose}`}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <b style={{ fontSize: 20 }}>{rupees(c.amountPaise)}</b>
          <span style={{ overflowWrap: "anywhere" }}>{c.purpose}</span>
          <span className="m3-small">{c.category} · {spentLabel(c.spentAt)}</span>
        </span>
        <StatusChip tone={tone(c.status)}>{STATUS_LABEL[c.status]}</StatusChip>
      </div>
      {c.status === "rejected" && c.reason && <span className="m3-small" style={{ color: "var(--m3-on-surface)" }}><b>Reason:</b> {c.reason}</span>}
      {c.status === "paid" && <span className="m3-small">Paid {c.paidAt ? spentLabel(c.paidAt) : ""}{c.paidRef ? ` · Ref ${c.paidRef}` : ""}</span>}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <FileLinks files={c.files} />
        {c.status === "submitted" && <Button variant="text" disabled={act.isPending} onClick={() => act.mutate({ action: "withdraw", id: c.id }, { onSuccess: () => toast.success("Claim withdrawn"), onError: (e) => toast.error(e.message) })}>Withdraw</Button>}
      </div>
    </li>
  );
}

export function ClaimsPage() {
  const q = useClaims();
  const [open, setOpen] = useState(false);
  const data = q.data;
  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead eyebrow="Money back" title="Reimbursements" back="/browse" />
      <Button style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}><Plus size={18} aria-hidden="true" />New claim</Button>
      {!data ? <QueryState error={q.error} onRetry={() => q.refetch()} what="your claims" /> : data.claims.length === 0 ? (
        <section className="td-card" style={{ alignItems: "center", textAlign: "center", gap: 10, padding: 28 }}>
          <span className="m3-icon m3-tone-primary" aria-hidden="true"><Receipt size={22} /></span>
          <b>No claims yet</b>
          <span className="m3-small">Spent on something for work? Claim it with the bill.</span>
        </section>
      ) : (
        <ul aria-label="Your claims" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          {data.claims.map((c) => <ClaimRowView key={c.id} c={c} />)}
        </ul>
      )}
      {open && data && <NewClaim categories={data.categories} onClose={() => setOpen(false)} />}
    </div>
  );
}
