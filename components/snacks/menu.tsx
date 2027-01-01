"use client";
// Today's snack menu (SnacksPhone / SnacksDesktop): the header with its countdown and result,
// the filter chips, and the collapsible sections of rows. Pure helpers sit at the top.
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { SECTION_LABEL, SNACK_BUDGET, SNACK_SECTIONS } from "@/lib/snacks-rules";
import type { SnackRow, Snacks } from "@/lib/queries";
import { SnackThumb } from "./snack-images";

export type SectionKey = (typeof SNACK_SECTIONS)[number] | "other" | "popular";
export type Filters = { veg: boolean; under30: boolean; group: boolean; bakery: boolean };
export const NO_FILTERS: Filters = { veg: false, under30: false, group: false, bakery: false };
const FILTERS: [keyof Filters, string, (x: SnackRow) => boolean][] = [
  ["veg", "Veg only", (x) => x.veg],
  ["under30", "Under ₹30", (x) => x.price !== null && x.price < 30],
  ["group", "Group deals", (x) => !!x.min],
  ["bakery", "Bakery", (x) => x.section === "bakery"],
];

// A photo's backdrop (and the emoji's) by section, from the boards' palette.
const TINT: Record<Exclude<SectionKey, "popular">, string> = { savoury: "#F6D8A8", sweet: "#EDE3D3", bakery: "#EFE0C2", healthy: "#D6EBC6", drinks: "#E4EEF5", other: "#FFF1C2" };
export const tint = (x: SnackRow) => TINT[x.section ?? "other"];

export function Thumb({ item, size, radius = 12 }: { item: SnackRow; size: number; radius?: number }) {
  // The photo an admin chose (Admin › Office › Snack shelf), else the first result for its name.
  return <SnackThumb name={item.photo?.q ?? item.name} index={item.photo?.i ?? 0} size={size} radius={radius} emoji={item.emoji} bg={tint(item)} />;
}

// "3:30 pm", the boards' way of writing the order time.
export function pmClock(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

// Seconds since midnight, office time.
export function istSeconds(now: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

// The countdown to today's order: "Order in 4h 28m", "Order in 12m 05s", red under ten minutes.
export function countdown(today: Snacks["today"], now: Date) {
  if (today.ordered) return { text: "Order placed", short: "Order placed", tone: "done" as const, left: 0 };
  const [h, m] = today.orderAt.split(":").map(Number);
  const left = Math.max(0, h * 3600 + m * 60 - istSeconds(now));
  if (!today.open || left === 0) return { text: "Picks closed", short: "Picks closed", tone: "closed" as const, left: 0 };
  const hrs = Math.floor(left / 3600), min = Math.floor((left % 3600) / 60), sec = left % 60;
  const span = hrs ? `${hrs}h ${String(min).padStart(2, "0")}m` : `${String(min).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
  return { text: `Order in ${span}`, short: `${span} left`, tone: left < 600 ? ("urgent" as const) : ("open" as const), left };
}

// What the menu shows: today's items (not the ones switched off), filtered, in sections.
export function menuSections(snacks: Snacks, q: string, f: Filters) {
  const items = snacks.shelf.filter((x) => !x.offToday);
  const needle = q.trim().toLowerCase();
  const pass = (x: SnackRow) => FILTERS.every(([k, , fn]) => !f[k] || fn(x)) && (!needle || x.name.toLowerCase().includes(needle));
  const popular = new Set(snacks.today.popular);
  const shown = items.filter(pass);
  const keys: SectionKey[] = ["popular", ...SNACK_SECTIONS, "other"];
  const sections = keys.map((key) => ({
    key,
    title: key === "popular" ? "Popular today" : SECTION_LABEL[key],
    items: shown.filter((x) => (key === "popular" ? popular.has(x.id) : (x.section ?? "other") === key)),
  })).filter((s) => s.items.length > 0);
  return { all: items, shown, sections, popular, filtering: !!needle || Object.values(f).some(Boolean) };
}

export function FilterChips({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  return (
    <div className="sn-chips" role="group" aria-label="Filter the menu">
      {FILTERS.map(([k, label]) => (
        <button key={k} type="button" className="sn-chip" aria-pressed={value[k]} onClick={() => onChange({ ...value, [k]: !value[k] })}>
          {label}{value[k] && <span aria-hidden="true">✕</span>}
        </button>
      ))}
    </div>
  );
}

// What you end up with, once the order is in.
function Result({ snacks, teaAt }: { snacks: Snacks; teaAt: string | null }) {
  const { today } = snacks;
  const byId = (id: string | null) => snacks.shelf.find((x) => x.id === id) ?? null;
  const r = today.result;
  const got = byId(r?.item ?? null), picked = byId(r?.picked ?? null);
  let title = "No snack for you today", line = "You didn't pick one. The menu opens again tomorrow.", tone: "ok" | "moved" | "none" = "none";
  if (r && got && r.item === r.picked) {
    tone = "ok";
    title = `You're getting ${got.name}`;
    line = got.min ? `The group deal made it: ${got.joined ?? got.min} of ${got.min}.` : teaAt ? `It comes with the ${teaAt} tea.` : "It comes with today's tea.";
  } else if (r && got) {
    tone = "moved";
    title = `You're getting ${got.name}`;
    line = `${picked?.name ?? "Your pick"} got ${r.joined ?? 0} of ${picked?.min ?? "?"}, so you get your backup.`;
  } else if (r) {
    line = r.joined !== undefined ? `${picked?.name ?? "Your pick"} got ${r.joined} of ${picked?.min ?? "?"}, and your backup isn't on today's menu.` : `${picked?.name ?? "Your pick"} came off today's menu.`;
  }
  return (
    <div className="sn-result" data-tone={tone} role="status">
      {got ? <Thumb item={got} size={44} /> : <span className="sn-result-ic" aria-hidden="true">🍽️</span>}
      <span><b>{title}</b><span className="sn-xs">{line}</span></span>
    </div>
  );
}

export function MenuHead({ snacks, now, teaAt }: { snacks: Snacks; now: Date; teaAt: string | null }) {
  const cd = countdown(snacks.today, now);
  return (
    <section className="sn-card sn-menuhead" aria-labelledby="sn-menu-h">
      <div className="sn-menuhead-top">
        <h2 id="sn-menu-h">Today&apos;s snack menu</h2>
        <span className="sn-countdown" data-tone={cd.tone}>{cd.text}</span>
      </div>
      <div className="sn-meta"><span>⏱ Order at {pmClock(snacks.today.orderAt)} ·</span><span>₹{SNACK_BUDGET} a head ·</span><span>Nobody sees who picked what</span></div>
      {snacks.today.extendedBy > 0 && !snacks.today.ordered && <span className="sn-ext">Extended +{snacks.today.extendedBy} min by an admin</span>}
      {snacks.today.ordered && <Result snacks={snacks} teaAt={teaAt} />}
    </section>
  );
}

// A deal's places, as drawn: one slot each (yours highlighted). A big deal would be a row of
// specks, so past 12 it's a single bar.
export function Slots({ n, min, you = false, small = false }: { n: number; min: number; you?: boolean; small?: boolean }) {
  if (min > 12) return (
    <div className={`sn-slotbar${small ? " sn-slots-sm" : ""}`} aria-hidden="true"><span style={{ width: `${Math.min(100, (n / min) * 100)}%` }} /></div>
  );
  return (
    <div className={`sn-slots${small ? " sn-slots-sm" : ""}`} aria-hidden="true">
      {Array.from({ length: min }, (_, k) => <span key={k} data-state={k < n - (you ? 1 : 0) ? "in" : you && k === n - 1 ? "you" : "open"} />)}
    </div>
  );
}

// A group deal's progress: a short bar and "3/5 joined" or "Deal on 5/5".
export function dealState(x: SnackRow, extra = 0) {
  const n = (x.joined ?? 0) + extra, min = x.min ?? 0;
  return { n, min, on: n >= min, pct: Math.min(100, min ? (n / min) * 100 : 0) };
}

export function MenuRow({ item, mine, popular, canPick, onPick, why, anchor = true }: {
  item: SnackRow; mine: boolean; popular: boolean; canPick: boolean; onPick: () => void; why: string;
  // The row's id for "See ›": only on its own section's copy, not the Popular one.
  anchor?: boolean;
}) {
  const deal = item.min ? dealState(item) : null;
  const label = mine ? "✓ PICKED" : deal ? "JOIN" : "PICK";
  const aria = `${mine ? "Picked: " : deal ? "Join " : "Pick "}${item.name}${item.price !== null ? `, ₹${item.price}` : ""}${deal ? `, group deal, ${deal.n} of ${deal.min}` : ""}`;
  return (
    <div className="sn-row" id={anchor ? `sn-item-${item.id}` : undefined} data-mine={mine || undefined}>
      <Thumb item={item} size={48} />
      <span className="sn-row-main">
        <span className="sn-row-name">
          <span className="sn-veg" data-veg={item.veg} role="img" aria-label={item.veg ? "Veg" : "Non-veg"}><i /></span>
          <b>{item.name}</b>
          {popular && <span className="sn-star" aria-label="Popular today">★</span>}
        </span>
        {deal ? (
          <span className="sn-deal">
            {item.price !== null && <b>₹{item.price}</b>}
            <span className="sn-deal-bar" aria-hidden="true"><span style={{ width: `${deal.pct}%` }} data-on={deal.on || undefined} /></span>
            <span className="sn-deal-n" data-on={deal.on || undefined}>{deal.on ? `Deal on ${deal.n}/${deal.min}` : `${deal.n}/${deal.min} joined`}</span>
            {item.note && <span className="sn-xs sn-deal-note">· {item.note}</span>}
          </span>
        ) : (item.price !== null || item.note) && (
          <span className="sn-xs sn-row-line">{item.price !== null && <b>₹{item.price}</b>}{item.price !== null && item.note && " · "}{item.note}</span>
        )}
      </span>
      <button type="button" className="sn-pick" aria-pressed={mine} aria-label={aria} title={why} aria-disabled={!canPick || undefined} onClick={() => { if (canPick) onPick(); }}>{label}</button>
    </div>
  );
}

export function MenuSection({ id, title, items, open, onToggle, children }: {
  id: string; title: string; items: SnackRow[]; open: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  const preview = items.slice(0, 3).map((x) => x.name).join(", ") + (items.length > 3 ? "…" : "");
  return (
    <section id={id} className="sn-card sn-sec" aria-label={title}>
      <button type="button" className="sn-sec-head" aria-expanded={open} onClick={onToggle}>
        <span className="sn-sec-title"><b>{title} <span>({items.length})</span></b>{!open && <span className="sn-xs">{preview}</span>}</span>
        <ChevronDown className="sn-sec-chev" size={22} aria-hidden="true" data-open={open || undefined} />
      </button>
      {open && children}
    </section>
  );
}
