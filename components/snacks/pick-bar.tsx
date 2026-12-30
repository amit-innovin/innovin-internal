"use client";
// Your pick, like a cart: a bar above the tab bar on phones (SnacksPhone), a card on the right
// on desktop (SnacksDesktop). Plus the section jumper: the phone's Menu button, the desktop rail.
import { useEffect, useState } from "react";
import type { Snacks, SnackRow, Tea } from "@/lib/queries";
import { clock } from "./tea";
import { countdown, dealState, pmClock, Slots, Thumb } from "./menu";

export type Jump = { id: string; label: string; n: number };

// What the bar and the card say, from the same facts.
function pickCopy(snacks: Snacks, gated: boolean, now: Date) {
  const { today } = snacks;
  const byId = (id: string | null) => snacks.shelf.find((x) => x.id === id) ?? null;
  const mine = byId(today.mine), backup = byId(today.backup);
  const cd = countdown(today, now);
  if (today.ordered) {
    const got = byId(today.result?.item ?? null);
    return { tone: "done" as const, item: got, title: got ? `Getting ${got.name}` : "No snack today", sub: "Order placed", mine, backup, deal: null };
  }
  if (mine?.offToday) {
    return { tone: "none" as const, item: mine, title: `${mine.name} is off today's menu`, sub: today.open ? "Pick something else" : "Picks are closed for today", mine: null, backup, deal: null };
  }
  if (mine) {
    const deal = mine.min ? dealState(mine) : null;
    const sub = deal
      ? `${deal.on ? "Deal on" : `${deal.n} of ${deal.min} joined`} · backup ${backup && !backup.offToday ? backup.name : "none, choose again"}`
      : today.open ? `Your pick · switch any time before ${pmClock(today.orderAt)}` : "Your pick · picks are closed";
    return { tone: "picked" as const, item: mine, title: `${mine.name}${mine.price !== null ? ` · ₹${mine.price}` : ""}`, sub, mine, backup, deal };
  }
  const sub = today.open ? cd.text.replace("Order in", "Order goes in") : "Picks are closed for today";
  return { tone: "none" as const, item: null, title: gated ? "Check in at the office to pick" : "No snack picked yet", sub, mine, backup, deal: null };
}

export function PickBar({ snacks, gated, now, onSee, onMenu }: { snacks: Snacks; gated: boolean; now: Date; onSee: (item: SnackRow) => void; onMenu: () => void }) {
  const c = pickCopy(snacks, gated, now);
  const cta = c.tone === "done" ? "" : c.tone === "picked" ? "See ›" : "Menu ›";
  return (
    <button type="button" className="sn-bar" data-tone={c.tone} onClick={() => (c.tone === "picked" && c.mine ? onSee(c.mine) : c.tone === "none" && onMenu())}
      aria-label={`${c.title}. ${c.sub}`}>
      {c.item ? <Thumb item={c.item} size={44} /> : <span className="sn-bar-ic" aria-hidden="true">🍽️</span>}
      <span className="sn-bar-text"><b>{c.title}</b><span>{c.sub}</span></span>
      {cta && <b className="sn-bar-cta" aria-hidden="true">{cta}</b>}
    </button>
  );
}

export function PickCard({ snacks, tea, gated, now, onSee, onRemove }: {
  snacks: Snacks; tea: Tea | undefined; gated: boolean; now: Date; onSee: (item: SnackRow) => void; onRemove: () => void;
}) {
  const c = pickCopy(snacks, gated, now);
  const cd = countdown(snacks.today, now);
  const teaLine = !tea?.round ? "No more rounds today" : tea.mine === true ? `On the ${clock(tea.round.at)} list` : tea.mine === false ? "Skipping" : "Not answered";
  return (
    <section className="sn-card sn-cart" aria-labelledby="sn-cart-h">
      <div className="sn-cart-top"><h2 id="sn-cart-h">Your pick</h2><span className="sn-countdown" data-tone={cd.tone}>{cd.short}</span></div>
      <div className="sn-cart-item" data-tone={c.tone}>
        {c.item ? <Thumb item={c.item} size={60} radius={14} /> : <span className="sn-cart-ic" aria-hidden="true">🍽️</span>}
        <span><b>{c.title}</b><span className="sn-xs">{c.sub}</span></span>
      </div>
      {c.deal && (
        <div className="sn-cart-deal">
          <Slots n={c.deal.n} min={c.deal.min} small />
          <span className="sn-deal-n" data-on={c.deal.on || undefined}>{c.deal.on ? `Deal on: ${c.deal.n} of ${c.deal.min}` : `${c.deal.n} of ${c.deal.min} joined · needs ${c.deal.min - c.deal.n} more`}</span>
          <span className="sn-xs">Backup if it falls short: <b>{c.backup?.name ?? "none"}</b></span>
        </div>
      )}
      {c.tone === "picked" && c.mine && (
        <div className="sn-cart-acts">
          <button type="button" className="sn-btn sn-btn-tonal" onClick={() => onSee(c.mine!)}>See in menu</button>
          {snacks.today.open && <button type="button" className="sn-btn sn-btn-outlined" onClick={onRemove}>Remove</button>}
        </div>
      )}
      {c.tone === "none" && <span className="sn-xs">{gated ? "Check in at the office above, then pick one thing from the menu." : snacks.today.open ? `Pick one thing from the menu. You can switch until ${pmClock(snacks.today.orderAt)}.` : "Picks open again tomorrow."}</span>}
      <div className="sn-cart-tea"><span>Tea</span><b>{teaLine}</b></div>
    </section>
  );
}

export function Rail({ jumps, note, onJump }: { jumps: Jump[]; note: string; onJump: (id: string) => void }) {
  return (
    <nav className="sn-rail" aria-label="Menu sections">
      <span className="sn-rail-h">Menu</span>
      {jumps.map((j) => <button key={j.id} type="button" className="sn-rail-btn" onClick={() => onJump(j.id)}><span>{j.label}</span><span>{j.n}</span></button>)}
      <span className="sn-xs sn-rail-note">{note}</span>
    </nav>
  );
}

// The phone's floating Menu button and its jump list.
export function Jumper({ jumps, open, onOpen, onClose, onJump }: { jumps: Jump[]; open: boolean; onOpen: () => void; onClose: () => void; onJump: (id: string) => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const [first, setFirst] = useState<HTMLButtonElement | null>(null);
  useEffect(() => { if (open) first?.focus(); }, [open, first]);
  return (
    <>
      {open && <div className="sn-scrim" onClick={onClose} aria-hidden="true" />}
      {open && (
        <div className="sn-jumps" role="menu" aria-label="Jump to a section">
          {jumps.map((j, i) => (
            <button key={j.id} ref={i === 0 ? setFirst : undefined} type="button" role="menuitem" onClick={() => { onClose(); onJump(j.id); }}>
              <span>{j.label}</span><span>{j.n}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" className="sn-fab" aria-expanded={open} aria-haspopup="menu" onClick={open ? onClose : onOpen}>☰ Menu</button>
    </>
  );
}
