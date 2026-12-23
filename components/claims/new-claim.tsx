"use client";
import { useRef, useState, type Dispatch, type DragEvent, type KeyboardEvent, type SetStateAction } from "react";
import { toast } from "sonner";
import { Sheet } from "@/components/m3/sheet";
import { dayLabel, likelyDuplicate, MAX_CLAIM_PAISE, MAX_FILE_BYTES, MAX_FILES_BYTES, parseAmount, rupees, spentAtFor, spentDayRange } from "@/lib/claims";
import { useClaimAction, type Claim } from "@/lib/queries";

// New claim in three steps (boards ClaimsPhone/ClaimsDesktop): the bill, the details, then a check
// before sending. Phones: a sheet, camera first. Desktop: a wide dialog, the bill on the left.
// The draft lives in the page, so closing the dialog (Esc, Cancel, a tap outside) never loses it.

type Upload = { name: string; dataUrl: string; mime: string; bytes: number; shrunk: boolean };
export type Draft = {
  step: "bill" | "details" | "review";
  bill: Upload | null; proof: Upload | null;
  amount: string; category: string; purpose: string;
  when: "today" | "yesterday" | "pick"; day: string; // day: YYYY-MM-DD (IST), for "pick"
  anyway: boolean; // send even though it looks like a repeat
};
export const emptyDraft = (): Draft => ({ step: "bill", bill: null, proof: null, amount: "", category: "", purpose: "", when: "today", day: "", anyway: false });
// "Claim again with a fix": the details come back, the bill doesn't.
export const draftFrom = (c: Claim): Draft => ({ ...emptyDraft(), amount: (c.amountPaise / 100).toFixed(c.amountPaise % 100 ? 2 : 0), category: c.category, purpose: c.purpose });

const MAX_SIDE = 1600;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const sizeOf = (dataUrl: string) => Math.floor((dataUrl.length - dataUrl.indexOf(",") - 1) * 3 / 4);
const kb = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);
const read = (blob: Blob) => new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });

// A picked file → what gets sent, or why it can't be. Photos are shrunk on the device (bills stay
// readable); PDFs go as they are.
async function prepare(file: File): Promise<Upload | { error: string }> {
  if (file.type === "application/pdf") {
    if (file.size > MAX_FILE_BYTES) return { error: `This PDF is ${kb(file.size)}. The limit is 2 MB per file.` };
    const dataUrl = await read(file);
    return { name: file.name, dataUrl, mime: file.type, bytes: sizeOf(dataUrl), shrunk: false };
  }
  if (!file.type.startsWith("image/")) return { error: "Only photos (JPEG, PNG, WebP) or PDFs" };
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    // A photo this browser can't decode still goes as it is if the server takes its type.
    if (PHOTO_TYPES.includes(file.type) && file.size <= MAX_FILE_BYTES) { const dataUrl = await read(file); return { name: file.name, dataUrl, mime: file.type, bytes: sizeOf(dataUrl), shrunk: false }; }
    return { error: "Couldn't read that photo. Try a JPEG or a screenshot of it." };
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // a transparent PNG would turn black as a JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
  if (!blob) return { error: "Couldn't read that photo. Try a JPEG or a screenshot of it." };
  if (blob.size > MAX_FILE_BYTES) return { error: "That photo is still over 2 MB. Try a smaller one." };
  const dataUrl = await read(blob);
  return { name: file.name.replace(/\.[^.]+$/, "") + ".jpg", dataUrl, mime: "image/jpeg", bytes: blob.size, shrunk: true };
}

const STEPS = [["bill", "Bill"], ["details", "Details"], ["review", "Review"]] as const;

export function NewClaim({ categories, mine, draft, setDraft, onClose, onSent }: {
  categories: string[]; mine: Claim[]; draft: Draft; setDraft: Dispatch<SetStateAction<Draft>>;
  onClose: () => void; onSent: (id: string | null) => void;
}) {
  const act = useClaimAction();
  const [error, setError] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const proofPick = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const now = Date.now();
  const range = spentDayRange(now);
  const today = range.max;
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const day = draft.when === "today" ? today : draft.when === "yesterday" ? yesterday : draft.day;
  const tooOld = !!day && day < range.min;
  const future = !!day && day > range.max;
  const paise = parseAmount(draft.amount);
  const overMax = !paise && Number(draft.amount.replace(/[₹,\s]/g, "")) * 100 > MAX_CLAIM_PAISE;
  const spentAt = day ? spentAtFor(day, now) : "";
  const dup = paise && spentAt ? likelyDuplicate(mine, mine[0]?.email ?? "", paise, new Date(Date.parse(`${spentAt}:00+05:30`)).toISOString()) : null;
  const detailsReady = !!draft.bill && !!paise && !!draft.category && !!draft.purpose.trim() && !!day && !tooOld && !future;
  const total = (draft.bill?.bytes ?? 0) + (draft.proof?.bytes ?? 0);
  const whenLabel = draft.when === "today" ? "Today" : draft.when === "yesterday" ? "Yesterday" : day ? dayLabel(`${day}T06:30:00.000Z`) : "";

  const takeBill = async (file: File | undefined) => {
    setOver(false);
    if (!file) return;
    setError(null); setReading(true);
    const got = await prepare(file).catch(() => ({ error: "Couldn't read that file. Try another photo or PDF." }));
    setReading(false);
    if ("error" in got) return setError(got.error);
    setDraft((d) => ({ ...d, bill: got, step: d.step === "bill" ? "details" : d.step }));
  };
  const takeProof = async (file: File | undefined) => {
    if (!file) return;
    setProofError(null);
    const got = await prepare(file).catch(() => ({ error: "Couldn't read that file. Try another photo or PDF." }));
    if ("error" in got) return setProofError(got.error);
    set({ proof: got });
  };
  const drop = (e: DragEvent) => { e.preventDefault(); void takeBill(e.dataTransfer.files[0]); };

  const send = () => {
    if (!detailsReady || !draft.bill || busy) return;
    if (total > MAX_FILES_BYTES) return setProofError("Keep the bill and proof under 3 MB together");
    setBusy(true);
    const before = new Set(mine.map((c) => c.id));
    act.mutate({
      action: "create", category: draft.category, purpose: draft.purpose.trim(), amount: draft.amount, spentAt,
      bill: { name: draft.bill.name, dataUrl: draft.bill.dataUrl },
      ...(draft.proof ? { proof: { name: draft.proof.name, dataUrl: draft.proof.dataUrl } } : {}),
      ...(dup || draft.anyway ? { confirmDuplicate: true } : {}),
    }, {
      onSuccess: (data) => {
        toast("Sent for approval. You can withdraw it until an admin decides.");
        onSent(data.claims.find((c) => !before.has(c.id))?.id ?? null);
      },
      onError: (e) => {
        if ((e as Error & { duplicate?: boolean }).duplicate) set({ anyway: true, step: "review" });
        toast.error(e.message);
      },
      onSettled: () => setBusy(false),
    });
  };
  // Enter goes on (not from a button, which Enter already presses, or from the date field).
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || !(e.target instanceof HTMLElement) || e.target.tagName === "BUTTON" || e.target.tagName === "A") return;
    if (draft.step === "details" && detailsReady) { e.preventDefault(); set({ step: "review" }); }
    else if (draft.step === "review") { e.preventDefault(); send(); }
  };

  const billLine = draft.bill && (
    <div className="cl-file">
      <span style={{ flex: 1, minWidth: 0 }}>
        <b className="cl-file-name">{draft.bill.mime === "application/pdf" ? "PDF" : "Bill"} · {kb(draft.bill.bytes)}</b>
        <span className="cl-ok">✓ Ready · under the 2 MB limit{draft.bill.shrunk ? " · shrunk on your device" : ""}</span>
      </span>
      <button type="button" className="m3-btn m3-btn-text" onClick={() => { set({ bill: null, step: "bill" }); setError(null); }}>{draft.bill.mime === "application/pdf" ? "Replace" : "Retake"}</button>
    </div>
  );

  return (
    <Sheet open onClose={onClose} label="New claim">
      <div className="cl-new" data-step={draft.step} onKeyDown={onKey}>
        <input ref={pick} type="file" accept="image/*,application/pdf" aria-label="Bill photo or PDF" hidden onChange={(e) => { void takeBill(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={camera} type="file" accept="image/*" capture="environment" aria-label="Take a photo of the bill" hidden onChange={(e) => { void takeBill(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={proofPick} type="file" accept="image/*,application/pdf" aria-label="Payment proof" hidden onChange={(e) => { void takeProof(e.target.files?.[0]); e.target.value = ""; }} />

        <header className="cl-new-head">
          <b className="cl-new-title">New claim</b>
          <ol className="cl-dots" aria-label="Steps">
            {STEPS.map(([k, label], i) => {
              const at = STEPS.findIndex(([s]) => s === draft.step);
              return <li key={k} data-on={i <= at ? "" : undefined} aria-current={k === draft.step ? "step" : undefined}><span aria-hidden="true" />{label}</li>;
            })}
          </ol>
          <button type="button" className="m3-btn m3-btn-text cl-new-cancel" onClick={onClose}>Cancel</button>
          <span className="cl-new-spacer cl-phone-only" aria-hidden="true" />
        </header>

        <div className="cl-new-body">
          {/* The bill: camera first on phones, a drop zone on desktop. */}
          <aside className="cl-new-bill" aria-label="Bill">
            {draft.bill ? (
              <>
                <div className="cl-new-preview">
                  {draft.bill.mime === "application/pdf"
                    ? <span className="cl-new-pdf"><span aria-hidden="true">📄</span>{draft.bill.name}</span>
                    : <img src={draft.bill.dataUrl} alt="The bill you picked" />}
                </div>
                {billLine}
              </>
            ) : (
              <>
                <b className="cl-new-h cl-phone-only">Snap the bill</b>
                <div className="cl-drop" data-over={over ? "" : undefined} onDragOver={(e) => { e.preventDefault(); if (!over) setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
                  <span aria-hidden="true" style={{ fontSize: 44 }}>🧾</span>
                  <b className="cl-wide-only">{over ? "Drop it here" : "Drag the bill here"}</b>
                  <span className="m3-small cl-wide-only">A photo or PDF of the bill · up to 2 MB</span>
                  <span className="m3-small cl-phone-only" style={{ textAlign: "center" }}>Fit the bill in the photo. Shrunk on your phone, so it stays under 2 MB.</span>
                  <span className="cl-drop-actions">
                    <button type="button" className="m3-btn m3-btn-filled cl-phone-only" disabled={reading} onClick={() => camera.current?.click()}>📷 Take a photo</button>
                    <button type="button" className="m3-btn m3-btn-filled cl-wide-only" disabled={reading} onClick={() => pick.current?.click()}>Choose a photo or PDF</button>
                    <button type="button" className="m3-btn m3-btn-outlined cl-phone-only" disabled={reading} onClick={() => pick.current?.click()}>Upload a photo or PDF</button>
                  </span>
                  {reading && <span className="m3-small" role="status">Reading the bill…</span>}
                </div>
                {error && <p className="cl-error" role="alert">{error}</p>}
                <div className="cl-tip cl-wide-only"><span aria-hidden="true">📱</span><span className="m3-small">On paper? Open inhouse on your phone and use its camera: Browse → Reimbursements → New claim.</span></div>
              </>
            )}
          </aside>

          <section className="cl-new-form">
            {draft.step === "bill" && (
              <div className="cl-wide-only cl-stack">
                <b className="cl-new-h">Start with the bill</b>
                <span className="m3-body" style={{ color: "var(--m3-on-surface-variant)" }}>Drop it on the left or choose a file.</span>
                <div className="cl-ghost" aria-hidden="true">
                  <span className="cl-ghost-box" style={{ height: 64 }} />
                  <span className="cl-chips">{categories.slice(0, 3).map((c) => <span key={c} className="cl-chip">{c}</span>)}</span>
                  <span className="cl-ghost-box" style={{ height: 44 }} />
                </div>
              </div>
            )}

            {draft.step === "details" && (
              <div className="cl-stack">
                <div className="cl-phone-only">{billLine}</div>
                <label className="cl-field">
                  <span className="cl-lbl">Amount</span>
                  <span className="cl-amount" data-bad={overMax ? "" : undefined}>
                    <b aria-hidden="true">₹</b>
                    <input inputMode="decimal" aria-label="Amount in rupees" autoComplete="off" value={draft.amount} onChange={(e) => set({ amount: e.target.value.replace(/[^\d.,]/g, "").slice(0, 12), anyway: false })} />
                  </span>
                  <span className="m3-small" style={overMax ? { color: "var(--m3-error)", fontWeight: 700 } : undefined}>{overMax ? "That's over ₹1,00,000, the most one claim can be." : "The total on the bill · up to ₹1,00,000"}</span>
                </label>
                <div className="cl-field" role="group" aria-label="What was it for?">
                  <span className="cl-lbl" aria-hidden="true">What was it for?</span>
                  <span className="cl-chips">{categories.map((c) => <button key={c} type="button" className="cl-chip cl-chip-strong" aria-pressed={draft.category === c} onClick={() => set({ category: c })}>{c}</button>)}</span>
                </div>
                <label className="cl-field">
                  <span className="cl-lbl">Purpose</span>
                  <input className="m3a-field" maxLength={200} placeholder="Cab to the client office" value={draft.purpose} onChange={(e) => set({ purpose: e.target.value })} />
                </label>
                <div className="cl-field" role="group" aria-label="When">
                  <span className="cl-lbl" aria-hidden="true">When</span>
                  <span className="cl-chips">
                    {([["today", "Today"], ["yesterday", "Yesterday"], ["pick", "Pick a date"]] as const).map(([k, label]) => (
                      <button key={k} type="button" className="cl-chip" aria-pressed={draft.when === k} onClick={() => set({ when: k, day: k === "pick" ? draft.day || yesterday : draft.day, anyway: false })}>{label}</button>
                    ))}
                  </span>
                  {draft.when === "pick" && (
                    <input type="date" className="m3a-field" aria-label="Day you spent it" min={range.min} max={range.max} value={draft.day} onChange={(e) => set({ day: e.target.value, anyway: false })} style={{ maxWidth: 220 }} />
                  )}
                  {tooOld && <span className="cl-bad">Claims must be within 90 days of spending. This one is from {dayLabel(`${day}T06:30:00.000Z`)}.</span>}
                  {future && <span className="cl-bad">That's in the future.</span>}
                </div>
                {dup && (
                  <div className="cl-warn" role="status"><b>Looks like one you already sent:</b> {rupees(dup.amountPaise)} · {dup.category} · {dayLabel(dup.spentAt)} ({dup.purpose}). Send this one anyway only if it's a different expense.</div>
                )}
                <div className="cl-new-foot">
                  <span className="m3-small cl-wide-only">Enter to review</span>
                  <button type="button" className="m3-btn m3-btn-filled cl-big-btn" disabled={!detailsReady} onClick={() => set({ step: "review" })}>Review</button>
                </div>
              </div>
            )}

            {draft.step === "review" && (
              <div className="cl-stack">
                <b className="cl-new-h">Check and send</b>
                <dl className="cl-sum">
                  <div><dt>Amount</dt><dd>{paise ? rupees(paise) : ""}</dd></div>
                  <div><dt>For</dt><dd>{draft.category}</dd></div>
                  <div><dt>Purpose</dt><dd>{draft.purpose.trim()}</dd></div>
                  <div><dt>When</dt><dd>{whenLabel}</dd></div>
                  <div><dt>Bill</dt><dd>{draft.bill ? `${draft.bill.mime === "application/pdf" ? "1 PDF" : "1 photo"}, ${kb(draft.bill.bytes)}` : ""}</dd></div>
                </dl>
                {(dup || draft.anyway) && <div className="cl-warn" role="status">Same amount and day as a claim you already sent.</div>}
                {draft.proof ? (
                  <div className="cl-file">
                    <span style={{ flex: 1 }}><b className="cl-file-name">✓ Payment proof added · {kb(draft.proof.bytes)}</b></span>
                    <button type="button" className="m3-btn m3-btn-text" onClick={() => set({ proof: null })}>Remove</button>
                  </div>
                ) : (
                  <button type="button" className="m3-btn cl-dashed" onClick={() => proofPick.current?.click()}>+ Add payment proof (optional)</button>
                )}
                {proofError && <p className="cl-error" role="alert">{proofError}</p>}
                <span className="m3-small">Any admin can approve it. You can withdraw it until then.</span>
                <div className="cl-new-foot">
                  <button type="button" className="m3-btn m3-btn-text" onClick={() => set({ step: "details" })}>Back</button>
                  <button type="button" className="m3-btn m3-btn-filled cl-big-btn" disabled={busy || !detailsReady} onClick={send}>{busy ? "Sending…" : dup || draft.anyway ? "Send anyway" : "Send for approval"}</button>
                </div>
              </div>
            )}
          </section>
        </div>
        <footer className="cl-new-keys cl-wide-only m3-small">Esc closes · Enter goes on</footer>
      </div>
    </Sheet>
  );
}
