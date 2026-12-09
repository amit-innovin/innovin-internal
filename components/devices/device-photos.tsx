"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import type { DeviceLogView, DeviceView } from "@/lib/devices";
import { REQUIRED_DEVICE_PHOTOS } from "@/lib/devices";
import { useDeviceAction } from "@/lib/queries";

export type DeviceSheetAction = "take" | "return" | "accept" | "report";

const SLOT_LABELS = ["Front", "Back", "Screen / Sides", "Extra"];
const ACTION_LABEL: Record<string, string> = {
  added: "Added",
  "owner-set": "Owner changed",
  "owner-accepted": "Owner accepted",
  taken: "Took it",
  returned: "Returned it",
  reported: "Reported a problem",
  status: "Status",
};

const IST = "Asia/Kolkata";
const day = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);
export function formatLogTime(iso: string) {
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return day(iso) === day(new Date().toISOString())
    ? `Today, ${time}`
    : `${new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short" }).format(new Date(iso))}, ${time}`;
}

async function compressPhoto(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= 350_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) { bmp.close(); return file; }
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

type PhotoItem = { file: File; url: string };

export function DeviceActionSheet({
  device,
  action,
  onClose,
}: {
  device: DeviceView;
  action: DeviceSheetAction;
  onClose: () => void;
}) {
  const act = useDeviceAction();
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [note, setNote] = useState("");
  const [reportProblem, setReportProblem] = useState(action === "report");
  const [compressing, setCompressing] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  useEffect(() => () => {
    for (const p of photosRef.current) URL.revokeObjectURL(p.url);
  }, []);

  const title = action === "take"
    ? (device.holder ? `Take over ${device.name}` : `Take ${device.name}`)
    : action === "return"
      ? (device.me.holder ? `Return ${device.name}` : `Check in ${device.name}`)
      : action === "accept"
        ? `Accept ${device.name}`
        : `Report a problem · ${device.name}`;

  const subtitle = action === "take" && device.holder
    ? `Currently with ${device.holder.name}. Upload 4 photos of its current condition.`
    : action === "accept"
      ? "Upload 4 condition photos to accept accountability for this device."
      : action === "report"
        ? "Upload 4 photos showing the issue and describe what's wrong."
        : "Upload 4 photos of the device's current condition.";

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setCompressing(true);
    try {
      const incoming = Array.from(list).filter((f) => f.type.startsWith("image/"));
      const compressed = await Promise.all(incoming.map(compressPhoto));
      setPhotos((prev) => [
        ...prev,
        ...compressed.map((file) => ({ file, url: URL.createObjectURL(file) })),
      ]);
    } finally {
      setCompressing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const removeAt = (idx: number) => {
    setPhotos((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const needsNote = action === "report" || reportProblem;
  const ready = photos.length >= REQUIRED_DEVICE_PHOTOS && (!needsNote || note.trim().length > 0) && !compressing && !act.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    const form = new FormData();
    form.set("action", action);
    form.set("id", device.id);
    form.set("note", note.trim());
    if (reportProblem && action !== "report") form.set("reportProblem", "true");
    for (const p of photos) form.append("photos", p.file, p.file.name);

    const doneMsg = action === "take"
      ? `${device.name} is with you now`
      : action === "return"
        ? `${device.name} returned`
        : action === "accept"
          ? `You're the owner of ${device.name}`
          : "Reported. Admins can see it.";

    act.mutate(form, {
      onSuccess: () => {
        toast.success(reportProblem && action !== "report" ? `${doneMsg} · problem reported` : doneMsg);
        onClose();
      },
      onError: (err) => toast.error(err.message),
    });
  };

  const slotCount = Math.max(REQUIRED_DEVICE_PHOTOS, photos.length + (photos.length >= REQUIRED_DEVICE_PHOTOS ? 1 : 0));

  return (
    <Sheet open onClose={onClose} label={title}>
      <form className="m3-stack" style={{ gap: 14 }} onSubmit={submit}>
        <div>
          <h2 className="m3-title" style={{ fontSize: 20, lineHeight: "26px" }}>{title}</h2>
          <span className="m3-small">{subtitle}</span>
        </div>

        <div className="m3-stack" style={{ gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>Condition photos</span>
            <span
              className="m3-chip"
              style={{
                height: 24,
                fontSize: 12,
                background: photos.length >= REQUIRED_DEVICE_PHOTOS ? "var(--m3-success-container)" : "var(--m3-surface-variant)",
                color: photos.length >= REQUIRED_DEVICE_PHOTOS ? "var(--m3-on-success-container)" : "var(--m3-on-surface-variant)",
              }}
            >
              {photos.length} / {REQUIRED_DEVICE_PHOTOS} required
            </span>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            aria-label="Upload device photos"
            style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
            onChange={(e) => void addFiles(e.target.files)}
          />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
            {Array.from({ length: slotCount }, (_, idx) => {
              const item = photos[idx];
              const slotLabel = SLOT_LABELS[idx] ?? `Photo ${idx + 1}`;
              if (item) {
                return (
                  <div
                    key={item.url}
                    style={{
                      position: "relative",
                      aspectRatio: "1",
                      borderRadius: 12,
                      overflow: "hidden",
                      border: "1px solid var(--m3-outline-variant)",
                      background: "var(--m3-surface-variant)",
                    }}
                  >
                    <img src={item.url} alt={slotLabel} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    <button
                      type="button"
                      aria-label={`Remove ${slotLabel}`}
                      onClick={() => removeAt(idx)}
                      style={{
                        position: "absolute",
                        top: 4,
                        right: 4,
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        border: 0,
                        background: "rgba(0,0,0,0.65)",
                        color: "#fff",
                        display: "grid",
                        placeItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                );
              }
              return (
                <button
                  key={`slot-${idx}`}
                  type="button"
                  disabled={compressing}
                  onClick={() => inputRef.current?.click()}
                  style={{
                    aspectRatio: "1",
                    borderRadius: 12,
                    border: "1.5px dashed var(--m3-outline)",
                    background: "var(--m3-surface-container-low, var(--m3-surface))",
                    color: "var(--m3-on-surface-variant)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                    padding: 6,
                    cursor: "pointer",
                    font: "inherit",
                    fontSize: 11,
                    fontWeight: 600,
                    textAlign: "center",
                  }}
                >
                  <Camera size={18} aria-hidden="true" />
                  <span>{slotLabel}</span>
                </button>
              );
            })}
          </div>
          {compressing && <span className="m3-small">Preparing photos…</span>}
        </div>

        {action !== "report" && (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 12px",
              borderRadius: 12,
              background: reportProblem ? "var(--m3-warn-container)" : "var(--m3-surface-container-low, var(--m3-surface))",
              color: reportProblem ? "var(--m3-on-warn-container)" : "var(--m3-on-surface)",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={reportProblem}
              onChange={(e) => setReportProblem(e.target.checked)}
              style={{ width: 18, height: 18 }}
            />
            <AlertTriangle size={16} aria-hidden="true" />
            <span>Report a problem with this device</span>
          </label>
        )}

        <label className="m3-stack" style={{ gap: 4 }}>
          <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>
            {needsNote ? "What's wrong?" : "Condition note (optional)"}
          </span>
          <input
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={needsNote ? "Cracked screen, won't charge…" : "Any scratches, accessories, or notes…"}
            className="m3a-field"
            style={{ height: 44 }}
          />
        </label>

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <Button type="button" variant="text" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!ready}>
            {act.isPending ? "Saving…" : action === "take" ? (device.holder ? "Take it over" : "Confirm take") : action === "return" ? "Confirm return" : action === "accept" ? "Accept & save" : "Report"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

export function DeviceHistoryList({ log }: { log: DeviceLogView[] }) {
  const [viewer, setViewer] = useState<{ photos: DeviceLogView["photos"]; index: number } | null>(null);

  if (log.length === 0) return <span className="m3-small">No history yet.</span>;

  return (
    <>
      <ol aria-label="History" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        {log.map((l) => (
          <li
            key={l.id}
            className="m3-stack"
            style={{
              gap: 6,
              paddingBottom: 10,
              borderBottom: "1px solid var(--m3-outline-variant)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 13 }}>
              <Clock size={13} aria-hidden="true" style={{ color: "var(--m3-outline)" }} />
              <b>{formatLogTime(l.at)}</b>
              <span>· {l.name}</span>
              <span
                className="m3-chip"
                style={{
                  height: 22,
                  padding: "0 8px",
                  fontSize: 11,
                  background: l.action === "reported" ? "var(--m3-warn-container)" : "var(--m3-surface-variant)",
                  color: l.action === "reported" ? "var(--m3-on-warn-container)" : "var(--m3-on-surface-variant)",
                }}
              >
                {ACTION_LABEL[l.action] ?? l.action}
              </span>
            </div>
            {l.note && (
              <span className="m3-small" style={{ color: "var(--m3-on-surface)" }}>{l.note}</span>
            )}
            {l.photos.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {l.photos.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-label={`View ${p.name}`}
                    onClick={() => setViewer({ photos: l.photos, index: idx })}
                    style={{
                      width: 56,
                      height: 56,
                      padding: 0,
                      borderRadius: 10,
                      overflow: "hidden",
                      border: "1px solid var(--m3-outline-variant)",
                      background: "var(--m3-surface-variant)",
                      cursor: "pointer",
                    }}
                  >
                    <img src={p.url} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>

      {viewer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Device photo"
          onClick={() => setViewer(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0,0,0,0.88)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <button
            type="button"
            aria-label="Close photo"
            onClick={() => setViewer(null)}
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              width: 40,
              height: 40,
              borderRadius: 20,
              border: 0,
              background: "rgba(255,255,255,0.18)",
              color: "#fff",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
            }}
          >
            <X size={20} />
          </button>
          {viewer.photos.length > 1 && (
            <button
              type="button"
              aria-label="Previous photo"
              onClick={(e) => {
                e.stopPropagation();
                setViewer((v) => v && { ...v, index: (v.index - 1 + v.photos.length) % v.photos.length });
              }}
              style={{
                position: "absolute",
                left: 16,
                width: 40,
                height: 40,
                borderRadius: 20,
                border: 0,
                background: "rgba(255,255,255,0.18)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
              }}
            >
              <ChevronLeft size={22} />
            </button>
          )}
          <img
            src={viewer.photos[viewer.index].url}
            alt={viewer.photos[viewer.index].name}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "100%", maxHeight: "85vh", borderRadius: 12, objectFit: "contain" }}
          />
          {viewer.photos.length > 1 && (
            <button
              type="button"
              aria-label="Next photo"
              onClick={(e) => {
                e.stopPropagation();
                setViewer((v) => v && { ...v, index: (v.index + 1) % v.photos.length });
              }}
              style={{
                position: "absolute",
                right: 16,
                width: 40,
                height: 40,
                borderRadius: 20,
                border: 0,
                background: "rgba(255,255,255,0.18)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
              }}
            >
              <ChevronRight size={22} />
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function DeviceHistorySheet({ device, onClose }: { device: DeviceView; onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} label={`${device.name} history`}>
      <div className="m3-stack" style={{ gap: 12 }}>
        <div>
          <h2 className="m3-title" style={{ fontSize: 20, lineHeight: "26px" }}>{device.name} · History</h2>
          <span className="m3-small">{[device.team, device.model].filter(Boolean).join(" · ") || "Company device"}</span>
        </div>
        <DeviceHistoryList log={device.log} />
      </div>
    </Sheet>
  );
}
