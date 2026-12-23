"use client";
import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Sheet } from "@/components/m3/sheet";
import { useWide } from "@/components/admin-app/inbox";
import { REQUIRED_DEVICE_PHOTOS, SLOTS, type DeviceLogView, type DevicePhotoView, type DeviceView } from "@/lib/devices";
import { useDeviceAction } from "@/lib/queries";
import { ACTION_LABEL, DeviceTile, DOT, first, historyWhat, logTime, statusNote } from "./device-ui";

// The photo flow (take / return / accept / report) and the photo viewer, as the DevicesPhone,
// DevicesDesktop and AdminDevices boards draw them. Four labelled slots: on a phone a slot offers
// the camera or the gallery (no `capture`, so photos already taken, or a blocked camera, never
// stop a handover); on a computer it opens the file picker or takes a dropped photo. Photos are shrunk on the device before upload.

export type DeviceSheetAction = "take" | "return" | "accept" | "report";

const TITLE: Record<DeviceSheetAction, string> = { take: "Taking it", return: "Returning it", accept: "Accepting it", report: "Report a problem" };
const FINISH: Record<DeviceSheetAction, string> = { take: "I'm taking it", return: "Return it", accept: "Accept", report: "Send report" };
const MAX_TOTAL = 4 * 1024 * 1024; // a request carries all four; the host caps one near 4.5 MB
const UNREADABLE = "Couldn't read that photo. Try a JPEG or a screenshot of it.";

// Shrinks a photo to 1280 px on its long side as a JPEG. A photo the browser can't decode (some
// HEIC) is kept as it is only while it's small enough to send; otherwise it's refused.
async function prepare(file: File): Promise<File | null> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return null;
  try {
    const bmp = await createImageBitmap(file);
    if (file.size <= 350_000) { bmp.close(); return file; }
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) { bmp.close(); return file.size <= 1_000_000 ? file : null; }
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file.size <= 1_000_000 ? file : null;
  }
}

type Shot = { file: File; url: string };

export function PhotoFlow({ device, action, onClose }: { device: DeviceView; action: DeviceSheetAction; onClose: () => void }) {
  const act = useDeviceAction();
  const wide = useWide();
  const [shots, setShots] = useState<(Shot | null)[]>(() => SLOTS.map(() => null));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef(0);
  const shotsRef = useRef(shots);
  shotsRef.current = shots;
  useEffect(() => () => { for (const s of shotsRef.current) if (s) URL.revokeObjectURL(s.url); }, []);

  const put = async (slot: number, file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(slot);
    const ready = await prepare(file);
    setBusy(null);
    if (!ready) return setError(file.type.startsWith("image/") ? UNREADABLE : "That isn't a photo. Try a JPEG or PNG.");
    const others = shotsRef.current.reduce((n, s, i) => n + (s && i !== slot ? s.file.size : 0), 0);
    if (others + ready.size > MAX_TOTAL) return setError(UNREADABLE);
    setShots((prev) => prev.map((s, i) => {
      if (i !== slot) return s;
      if (s) URL.revokeObjectURL(s.url);
      return { file: ready, url: URL.createObjectURL(ready) };
    }));
  };
  const pick = (slot: number) => { target.current = slot; input.current?.click(); };
  const drop = (slot: number) => (e: DragEvent) => { e.preventDefault(); setOver(null); void put(slot, e.dataTransfer.files[0]); };

  const have = shots.filter(Boolean).length;
  const left = REQUIRED_DEVICE_PHOTOS - have;
  const report = action === "report";
  const ready = left === 0 && (!report || note.trim().length > 0) && busy === null && !act.isPending;
  const from = action === "take" && device.holder && !device.me.holder ? first(device.holder.name) : null;
  const done = { take: `It's with you now.${from ? ` The handover from ${from} is in History.` : ""}`, return: "Returned. Thanks!", accept: "Accepted. You're its owner now.", report: "Reported to admins with the photos." }[action];

  const submit = () => {
    if (!ready) return;
    const form = new FormData();
    form.set("action", action);
    form.set("id", device.id);
    form.set("note", note.trim());
    for (const s of shots) if (s) form.append("photos", s.file, s.file.name);
    act.mutate(form, { onSuccess: () => { toast(done); onClose(); }, onError: (e) => setError(e.message) });
  };

  return (
    <Sheet open onClose={onClose} label={`${TITLE[action]} · ${device.name}`}>
      <form className="dv-flow" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="dv-flow-head">
          <DeviceTile d={device} size={44} />
          <b className="dv-flow-title">{TITLE[action]} · {device.name}</b>
          <button type="button" className="m3-btn m3-btn-text dv-wide-only" onClick={onClose}>Cancel</button>
        </div>
        <span className="m3-small">
          {wide
            ? "4 photos so everyone can see the condition when it changes hands. Upload them from this computer or drop them on a slot; they're shrunk before upload. On a phone you can use the camera instead."
            : "4 photos so everyone can see the condition when it changes hands. Shrunk on your phone before upload."}
        </span>
        <input ref={input} type="file" accept="image/*" hidden aria-label="Photo of the device"
          onChange={(e) => { void put(target.current, e.target.files?.[0]); e.target.value = ""; }} />
        <div className="dv-slots">
          {SLOTS.map((label, i) => {
            const s = shots[i];
            return (
              <button key={label} type="button" className="dv-slot" data-full={s ? "" : undefined} data-over={over === i ? "" : undefined}
                aria-label={s ? `${label} photo, ${wide ? "click" : "tap"} to replace` : `${label} photo`} disabled={busy !== null}
                onClick={() => pick(i)} onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver(null)} onDrop={drop(i)}>
                {s && <img src={s.url} alt="" />}
                <span className="dv-slot-text">
                  {!s && <span className="dv-slot-icon" aria-hidden="true">{busy === i ? "…" : wide ? "⬆" : "📷"}</span>}
                  <span>{label}{s ? " ✓" : ""}</span>
                  {wide && <span className="dv-slot-sub">{s ? "Click to replace" : "Choose or drop a photo"}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <div className="dv-progress">
          <span className="dv-bar"><span style={{ width: `${(have / REQUIRED_DEVICE_PHOTOS) * 100}%` }} /></span>
          <span className="m3-small dv-wide-only dv-num">{have} of {REQUIRED_DEVICE_PHOTOS}</span>
        </div>
        <label className="dv-field">
          <span className="m3-small dv-label">{report ? "What's wrong?" : "Condition note (optional)"}</span>
          <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={report ? "Cracked corner, won't charge…" : "Any scratches, accessories…"} />
        </label>
        {error && <p className="dv-error" role="alert">{error}</p>}
        <div className="dv-flow-foot">
          <span className="m3-small dv-wide-only" style={{ flex: 1 }}>Esc closes · Enter finishes</span>
          <button type="submit" className="m3-btn m3-btn-filled dv-finish" disabled={!ready}>
            {act.isPending ? "Saving…" : left > 0 ? `${left} more photo${left === 1 ? "" : "s"}` : FINISH[action]}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

// A set of condition photos: one history entry's four, with what happened.
export type PhotoSet = { id: string; caption: string; note: string; who: string; at: string; action: string; photos: DevicePhotoView[] };
export const photoSets = (log: DeviceLogView[]): PhotoSet[] =>
  log.filter((l) => l.photos.length).map((l) => ({ id: l.id, caption: `${ACTION_LABEL[l.action] ?? l.action} · ${l.name} · ${logTime(l.at)}`, note: l.note, who: l.name, at: l.at, action: ACTION_LABEL[l.action] ?? l.action, photos: l.photos }));
const slotName = (p: DevicePhotoView, i: number) => (p.slot !== null ? SLOTS[p.slot] : `Photo ${i + 1}`);

// Full screen: every photo, or one angle over time ("Front over time"). ‹ › or ← →, swipe on a
// phone, Esc closes. Opened from inside a sheet, so it takes Esc before the sheet sees it.
export function PhotoViewer({ sets, start, onClose }: { sets: PhotoSet[]; start: { set: string; photo: string }; onClose: () => void }) {
  const [angle, setAngle] = useState<number | null>(null);
  const flat = useMemo(() => sets.flatMap((s) => s.photos.map((p, i) => ({ s, p, i }))), [sets]);
  const list = angle === null ? flat : flat.filter((f) => f.p.slot === angle);
  const [at, setAt] = useState(() => Math.max(0, flat.findIndex((f) => f.s.id === start.set && f.p.id === start.photo)));
  const i = Math.min(at, Math.max(0, list.length - 1));
  const cur = list[i];
  const step = (d: number) => list.length && setAt((i + d + list.length) % list.length);
  const swipe = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const stepRef = useRef(step);
  stepRef.current = step;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      else if (e.key === "ArrowRight") stepRef.current(1);
      else if (e.key === "ArrowLeft") stepRef.current(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);
  if (!cur || typeof document === "undefined") return null;
  const down = (e: PointerEvent) => { swipe.current = e.clientX; };
  const up = (e: PointerEvent) => { if (swipe.current === null) return; const dx = e.clientX - swipe.current; swipe.current = null; if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1); };

  return createPortal(
    <div className="m3 dv-viewer" role="dialog" aria-modal="true" aria-label="Condition photos" ref={box} tabIndex={-1} onClick={onClose}>
      <button type="button" className="dv-viewer-close" aria-label="Close photos" onClick={onClose}>✕</button>
      <div className="dv-viewer-angles" role="group" aria-label="Angle" onClick={(e) => e.stopPropagation()}>
        {[null, 0, 1, 2, 3].map((a) => (
          <button key={String(a)} type="button" aria-pressed={angle === a} onClick={() => { setAngle(a); setAt(0); }}>{a === null ? "All angles" : `${SLOTS[a]} over time`}</button>
        ))}
      </div>
      <div className="dv-viewer-stage">
        <button type="button" className="dv-viewer-nav" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); step(-1); }}>‹</button>
        <div className="dv-viewer-photo" onClick={(e) => e.stopPropagation()} onPointerDown={down} onPointerUp={up}>
          <img key={cur.p.id} src={cur.p.url} alt={`${slotName(cur.p, cur.i)} · ${cur.s.caption}`} draggable={false} />
          <span className="dv-viewer-angle">{slotName(cur.p, cur.i)}</span>
          <span className="dv-viewer-count">{i + 1} of {list.length}</span>
        </div>
        <button type="button" className="dv-viewer-nav" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); step(1); }}>›</button>
      </div>
      <div className="dv-viewer-caption" onClick={(e) => e.stopPropagation()}><b>{cur.s.caption}</b><span>{cur.s.note || "No note"}</span></div>
      <div className="dv-viewer-strip" onClick={(e) => e.stopPropagation()}>
        {list.map((f, j) => (
          <button key={`${f.s.id}-${f.p.id}`} type="button" aria-label={`Photo ${j + 1}`} aria-current={j === i ? "true" : undefined} onClick={() => setAt(j)}>
            <img src={f.p.url} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <span className="dv-viewer-hint">Swipe or use ← → · Esc to close</span>
    </div>,
    document.body,
  );
}

// "Last condition photos": the newest set of four. A tap opens the viewer at that photo.
export function LatestPhotos({ sets, onOpen, label }: { sets: PhotoSet[]; onOpen: (set: string, photo: string) => void; label?: (s: PhotoSet) => string }) {
  const s = sets[0];
  if (!s) return null;
  return (
    <section className="dv-latest" aria-label="Last condition photos">
      {label && <b className="dv-sub">{label(s)}</b>}
      <div className="dv-latest-row">
        {s.photos.map((p, i) => (
          <button key={p.id} type="button" className="dv-latest-photo" aria-label={`Open ${slotName(p, i)} full size`} onClick={() => onOpen(s.id, p.id)}>
            <img src={p.url} alt="" loading="lazy" /><span>{slotName(p, i)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// History, newest first. Members: a dot, what happened, when, the note and "4 photos". Admins: when ·
// who · an action tag, the note, and the photos as thumbnails.
export function History({ log, admin, onOpen }: { log: DeviceLogView[]; admin?: boolean; onOpen: (set: string, photo: string) => void }) {
  if (!log.length) return <span className="m3-small">No history yet.</span>;
  return (
    <ol className="dv-history" aria-label="History">
      {log.map((l) => admin ? (
        <li key={l.id} className="dv-hist-admin">
          <span className="dv-hist-line"><span aria-hidden="true">🕘</span><b>{logTime(l.at)}</b><span>· {l.name}</span><span className="dv-tag" data-tone={l.action === "reported" ? "lost" : l.action === "status" ? "bad" : "plain"}>{ACTION_LABEL[l.action] ?? l.action}</span></span>
          {(l.note || l.from) && <span className="m3-small dv-hist-note">{[l.from ? `From ${l.from}` : "", l.action === "status" ? statusNote(l.note) : l.note].filter(Boolean).join(" · ")}</span>}
          {l.photos.length > 0 && (
            <span className="dv-thumbs">
              {l.photos.map((p, i) => <button key={p.id} type="button" className="dv-thumb" aria-label={`Open ${slotName(p, i)} from ${logTime(l.at)}`} onClick={() => onOpen(l.id, p.id)}><img src={p.url} alt="" loading="lazy" /></button>)}
            </span>
          )}
        </li>
      ) : (
        <li key={l.id} className="dv-hist">
          <span className="dv-dot" style={{ background: DOT[l.action] ?? "#71787E" }} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="dv-hist-what">{historyWhat(l)}</span>
            <span className="m3-small" style={{ display: "block" }}>{logTime(l.at)}{l.note && l.action !== "status" && l.action !== "owner-set" && l.action !== "added" ? ` · “${l.note}”` : ""}</span>
          </span>
          {l.photos.length > 0 && <button type="button" className="dv-link" onClick={() => onOpen(l.id, l.photos[0].id)}>{l.photos.length} photos</button>}
        </li>
      ))}
    </ol>
  );
}
