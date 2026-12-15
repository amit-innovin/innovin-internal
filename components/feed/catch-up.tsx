"use client";
import { useEffect, useRef, useState } from "react";
import { useMarkFeedSeen } from "@/lib/queries";
import type { FeedPost } from "@/lib/feed";
import { PostCard } from "./post-card";

const SWIPE_PX = 80;
const FLY_MS = 240;
const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// New since yesterday: one card at a time, oldest first, with Back/Next, a swipe, and on a laptop
// clickable progress segments and the ← → keys. Showing a card moves the seen watermark up to it.
// Taps on the card's own buttons never swipe.
export function CatchUp({ items, index, onIndex, seenAt, wide }: { items: FeedPost[]; index: number; onIndex: (i: number) => void; seenAt: string; wide: boolean }) {
  const markSeen = useMarkFeedSeen();
  const markRef = useRef(markSeen);
  markRef.current = markSeen;
  const [dx, setDx] = useState(0);
  const [fly, setFly] = useState(false);
  const start = useRef<{ x: number; t: number } | null>(null);
  const flyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const item = items[index];
  const last = useRef(seenAt);

  useEffect(() => {
    if (item && item.at > last.current) {
      last.current = item.at;
      markRef.current.mutate(item.at);
    }
  }, [item]);
  useEffect(() => () => clearTimeout(flyTimer.current), []);

  const jump = (i: number) => { clearTimeout(flyTimer.current); setFly(false); setDx(0); onIndex(Math.max(0, Math.min(items.length, i))); };
  const next = () => {
    if (index >= items.length) return;
    // A second tap while the card is still flying away counts too: skip the rest of the flight.
    if (fly) return jump(index + 2);
    if (reduced()) return jump(index + 1);
    setFly(true);
    clearTimeout(flyTimer.current);
    flyTimer.current = setTimeout(() => jump(index + 1), FLY_MS);
  };
  const back = () => { if (index > 0) jump(index - 1); };
  const nav = useRef({ next, back });
  nav.current = { next, back };

  // ← → on a laptop, unless you're typing or a dialog is open.
  useEffect(() => {
    if (!wide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); nav.current.next(); }
      if (e.key === "ArrowLeft") { e.preventDefault(); nav.current.back(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wide]);

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    start.current = { x: e.clientX, t: e.timeStamp };
  };
  const onMove = (e: React.PointerEvent) => { if (start.current) setDx(e.clientX - start.current.x); };
  const onUp = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    start.current = null;
    const v = (e.clientX - s.x) / Math.max(1, e.timeStamp - s.t);
    if (dx <= -SWIPE_PX || v < -0.6) return next();
    setDx(0);
    if (dx >= SWIPE_PX || v > 0.6) back();
  };
  if (!item) return null;

  const transform = fly ? "translateX(-480px) rotate(-16deg)" : `translateX(${dx}px) rotate(${dx / 22}deg)`;
  return (
    <section aria-label="New posts" className="fd-stack">
      <div className="fd-segs" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((it, i) => {
          const bg = i < index ? "var(--m3-primary)" : i === index ? "#7FB6D6" : "#D7DCE3";
          return wide
            ? <button key={it.id} type="button" aria-label={`Post ${i + 1} of ${items.length}`} aria-current={i === index ? "step" : undefined} onClick={() => jump(i)} className="fd-seg" style={{ background: bg }} />
            : <span key={it.id} aria-hidden="true" className="fd-seg" style={{ background: bg }} />;
        })}
      </div>
      <div style={{ position: "relative" }}>
        {index + 2 < items.length && <div aria-hidden="true" className="fd-peek" style={{ left: 14, right: 14, top: 16, bottom: -8, background: "#E1E5EC" }} />}
        {index + 1 < items.length && <div aria-hidden="true" className="fd-peek" style={{ left: 7, right: 7, top: 8, bottom: -4, background: "#EBEEF4" }} />}
        <div aria-live="polite" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { start.current = null; setDx(0); }}
          style={{ position: "relative", display: "flex", touchAction: "pan-y", userSelect: "none", transform, transition: start.current ? "none" : "transform .4s cubic-bezier(.3,1.25,.5,1)" }}>
          <PostCard key={item.id} item={item} style={{ flex: 1, minHeight: 380 }} />
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 8 }}>
        <button type="button" className="fd-btn fd-btn-outlined" disabled={index === 0} onClick={back} style={{ opacity: index === 0 ? 0.4 : 1 }}>{wide ? "← Back" : "Back"}</button>
        <span className="fd-xs">{wide ? "Swipe, or press ← →" : "Swipe to go on"}</span>
        <button type="button" className="fd-btn fd-btn-filled" onClick={next}>{wide ? "Next →" : "Next"}</button>
      </div>
    </section>
  );
}
