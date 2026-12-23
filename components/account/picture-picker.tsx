"use client";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { X } from "lucide-react";
import { initials } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { AVATARS, TONES, type Pic } from "@/lib/picture-choices";

// "Your picture" (boards AccountDesktop/AccountPhone): choose a photo, an avatar or your initials.
// "Take a photo" shows on touch screens only: it opens the phone's own camera through the file input
// (`capture`), so no camera permission is asked and the `camera=()` policy stays. No webcam on desktop.
export type PictureChoice = { kind: "initials"; tone: number } | { kind: "avatar"; emoji: string } | { kind: "photo"; dataUrl: string; kb: number };

const OUT = 512; // saved size, px
const RING = 210; // the crop circle, px
const MIN_ZOOM = 100, MAX_ZOOM = 250;
// A held send can be flushed by a page hide, and the browser caps that request near 64 KB, so the
// photo is squeezed under this many base64 characters (it's normally ~30 KB at the first quality).
const MAX_DATA_URL = 60_000;

type Loaded = { url: string; img: HTMLImageElement; w: number; h: number; bytes: number };

const mb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}
function readDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("read"));
    r.readAsDataURL(blob);
  });
}

// Draws the circle's square onto a fresh canvas, so EXIF (and its location) never comes along, and
// encodes WebP, or JPEG where the browser can't (Safari hands back PNG when asked for WebP).
async function encode(src: Loaded, zoom: number, x: number, y: number): Promise<{ dataUrl: string; kb: number } | null> {
  const scale = (RING / Math.min(src.w, src.h)) * (zoom / 100); // screen px per image px
  const side = RING / scale;
  const cx = src.w / 2 - x / scale, cy = src.h / 2 - y / scale;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = OUT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, OUT, OUT);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src.img, cx - side / 2, cy - side / 2, side, side, 0, 0, OUT, OUT);
  for (const quality of [0.85, 0.72, 0.6, 0.48]) {
    let blob = await toBlob(canvas, "image/webp", quality);
    if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", quality);
    if (!blob || (blob.type !== "image/webp" && blob.type !== "image/jpeg")) return null;
    const dataUrl = await readDataUrl(blob);
    if (dataUrl.length <= MAX_DATA_URL) return { dataUrl, kb: Math.max(1, Math.round(blob.size / 1000)) };
  }
  return null;
}

function Crop({ src, onBack, onUse }: { src: Loaded; onBack: () => void; onUse: (c: { dataUrl: string; kb: number }) => void }) {
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const base = RING / Math.min(src.w, src.h);
  const w = src.w * base * (zoom / 100), h = src.h * base * (zoom / 100);
  // The photo always covers the circle.
  const clamp = (p: { x: number; y: number }, z = zoom) => {
    const mx = Math.max(0, (src.w * base * (z / 100) - RING) / 2), my = Math.max(0, (src.h * base * (z / 100) - RING) / 2);
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) };
  };
  const zoomTo = (z: number) => { const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)); setZoom(next); setPos((p) => clamp(p, next)); };
  const estimate = Math.round(22 + ((zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 10);

  async function use() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const out = await encode(src, zoom, pos.x, pos.y).catch(() => null);
    setBusy(false);
    if (!out) return setError("Couldn't shrink that photo. Try another one.");
    onUse(out);
  }

  const down = (e: PointerEvent<HTMLDivElement>) => { drag.current = { x: e.clientX - pos.x, y: e.clientY - pos.y }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent<HTMLDivElement>) => { if (drag.current) setPos(clamp({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y })); };
  const wheel = (e: WheelEvent<HTMLDivElement>) => zoomTo(zoom - Math.sign(e.deltaY) * 10);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (step) { e.preventDefault(); setPos((p) => clamp({ x: p.x + step[0], y: p.y + step[1] })); }
    else if (e.key === "+" || e.key === "=") zoomTo(zoom + 10);
    else if (e.key === "-") zoomTo(zoom - 10);
  };

  return (
    <div className="ac-crop" onKeyDown={(e) => { if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); void use(); } }}>
      <h2 className="ac-sheet-title">Move and zoom</h2>
      <div className="ac-crop-grid">
        <div className="ac-crop-box" tabIndex={0} role="group" aria-label="Photo position. Drag, or use the arrow keys to move and + or − to zoom."
          onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onWheel={wheel} onKeyDown={keys}>
          <img src={src.url} alt="" draggable={false} style={{ width: w, height: h, transform: `translate(${pos.x}px, ${pos.y}px)` }} />
          <span className="ac-crop-ring" aria-hidden="true" />
        </div>
        <div className="ac-crop-side">
          <span className="m3-small">Drag to move. Scroll or use the slider to zoom.</span>
          <label className="ac-zoom"><span aria-hidden="true">−</span>
            <input type="range" min={MIN_ZOOM} max={MAX_ZOOM} value={zoom} onChange={(e) => zoomTo(Number(e.target.value))} aria-label="Zoom" />
            <span aria-hidden="true">+</span></label>
          <div className="ac-facts">
            <span><span>Your photo</span><b>{src.w} × {src.h} · {mb(src.bytes)}</b></span>
            <span><span>Saved as</span><b style={{ color: "#2E7D4F" }}>{OUT} × {OUT} · ~{estimate} KB</b></span>
            <span className="m3-small">Cropped to a circle, shrunk on your device before it uploads, and location data is removed.</span>
          </div>
          <span className="ac-preview">
            <span className="ac-preview-pic" aria-hidden="true">
              <img src={src.url} alt="" draggable={false} style={{ width: w * (56 / RING), height: h * (56 / RING), transform: `translate(${pos.x * (56 / RING)}px, ${pos.y * (56 / RING)}px)` }} />
            </span>
            <span className="m3-small">Preview next to your name</span>
          </span>
          {error && <p className="ac-error" role="alert">{error}</p>}
        </div>
      </div>
      <div className="ac-crop-actions">
        <button type="button" className="m3-btn m3-btn-outlined" onClick={onBack} disabled={busy}>Back</button>
        <button type="button" className="m3-btn m3-btn-filled" onClick={() => void use()} disabled={busy} style={{ minWidth: 170 }}>
          {busy && <span className="ac-spin" aria-hidden="true" />}{busy ? "Compressing…" : "Use this photo"}
        </button>
      </div>
    </div>
  );
}

export function PicturePicker({ name, pic, defaultTone, onPick, onClose }: { name: string; pic: Pic | null; defaultTone: number; onPick: (c: PictureChoice) => void; onClose: () => void }) {
  const [src, setSrc] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src.url); }, [src]);

  function load(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("That isn't a photo. Try a JPEG or PNG.");
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setSrc({ url, img, w: img.naturalWidth, h: img.naturalHeight, bytes: file.size });
    img.onerror = () => { URL.revokeObjectURL(url); setError("Couldn't read that photo. Try a JPEG or PNG."); };
    img.src = url;
  }
  // Both inputs (camera and files) feed the same checks; clearing the value lets the same photo be picked again.
  const picked = (e: ChangeEvent<HTMLInputElement>) => { load(e.target.files?.[0]); e.target.value = ""; };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); load(e.dataTransfer.files[0]); };
  const tone = pic?.kind === "initials" ? pic.tone : pic ? -1 : defaultTone;

  return (
    <Sheet open onClose={onClose} label={src ? "Move and zoom" : "Your picture"}>
      <div className="ac-sheet">
        {src ? (
          <Crop src={src} onBack={() => setSrc(null)} onUse={(c) => onPick({ kind: "photo", ...c })} />
        ) : (
          <>
            <div className="ac-sheet-head">
              <span style={{ flex: 1 }}>
                <h2 className="ac-sheet-title">Your picture</h2>
                <span className="m3-small">Everyone at Innovin sees it next to your name.</span>
              </span>
              <button type="button" className="ac-close ac-wide-only" onClick={onClose} aria-label="Close" title="Close (Esc)"><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="ac-picks">
              <button type="button" className="ac-choose ac-camera" onClick={() => camera.current?.click()}>📷 Take a photo</button>
              <button type="button" className={`ac-choose${over ? " over" : ""}`} onClick={() => input.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
                🖼 Choose a photo<span className="m3-small ac-wide-only">or drop one here</span>
              </button>
            </div>
            <input ref={camera} type="file" accept="image/*" capture="user" hidden aria-label="Take a photo" onChange={picked} />
            <input ref={input} type="file" accept="image/*" hidden aria-label="Choose a photo" onChange={picked} />
            {error && <p className="ac-error" role="alert">{error}</p>}
            <b className="ac-label">Or pick an avatar</b>
            <div className="ac-avatars">
              {AVATARS.map((a) => {
                const on = pic?.kind === "avatar" && pic.emoji === a.emoji;
                return <button key={a.emoji} type="button" aria-label={`Avatar ${a.emoji}`} aria-pressed={on} className={on ? "on" : undefined} style={{ background: a.bg }}
                  onClick={() => onPick({ kind: "avatar", emoji: a.emoji })}>{a.emoji}</button>;
              })}
            </div>
            <b className="ac-label">Or just your initials</b>
            <div className="ac-tones">
              {TONES.map((t, i) => (
                <button key={t.bg} type="button" aria-label={`Initials, colour ${i + 1}`} aria-pressed={tone === i} className={tone === i ? "on" : undefined}
                  style={{ background: t.bg, color: t.fg }} onClick={() => onPick({ kind: "initials", tone: i })}>{initials(name)}</button>
              ))}
            </div>
            {pic?.kind === "photo" && <button type="button" className="ac-remove" onClick={() => onPick({ kind: "initials", tone: defaultTone })}>Remove photo</button>}
          </>
        )}
        <span className="m3-small ac-wide-only">Esc closes · Enter confirms</span>
      </div>
    </Sheet>
  );
}
