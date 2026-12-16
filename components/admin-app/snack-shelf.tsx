"use client";
// Admin › Office › Snack shelf (board AdminOffice): today's order with group deals and the text for
// the vendor, the shelf with its item editor, and members' ideas. Sub-tab in the URL (?sub=).
// Snack picks are anonymous: admins see counts, never names.
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Cookie } from "lucide-react";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { SnackImagesSheet, SnackThumb } from "@/components/snacks/snack-images";
import { clock } from "@/components/snacks/tea";
import { tint } from "@/components/snacks/menu";
import { useExtendSnackOrder, useSnacks, useSnackTimes, useSnackWrite, type Snacks, type SnackRow, type SnackSection } from "@/lib/queries";
import { SECTION_LABEL, SNACK_BUDGET, SNACK_SECTIONS } from "@/lib/snacks-rules";
import { clockIST, dayLabel, hm, Loading, Switch, todayIST, useSnack } from "./ui";

type Sub = "today" | "shelf" | "ideas";
type Fields = { name: string; note: string; price: number | null; section: SnackSection | null; veg: boolean; emoji: string; min: number | null };
type Photo = { query: string; index: number };
const blank: Fields = { name: "", note: "", price: null, section: null, veg: true, emoji: "", min: null };
const fieldsOf = (x: SnackRow): Fields => ({ name: x.name, note: x.note, price: x.price, section: x.section, veg: x.veg, emoji: x.emoji ?? "", min: x.min });
const body = (f: Fields) => ({ name: f.name.trim(), note: f.note.trim(), price: f.price, section: f.section, veg: f.veg, emoji: f.emoji.trim(), min: f.min });

function Thumb({ x, photo, size = 36 }: { x: SnackRow; photo?: Photo; size?: number }) {
  return <SnackThumb name={photo?.query ?? x.name} index={photo?.index ?? 0} size={size} radius={12} emoji={x.emoji} bg={tint(x)} />;
}

export function SnackShelf() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const sub: Sub = (["today", "shelf", "ideas"] as const).find((t) => t === params.get("sub")) ?? "today";
  const snacks = useSnacks();
  const [browse, setBrowse] = useState<string | null>(null);
  const [photos, setPhotos] = useState<Record<string, Photo>>({});
  const snack = useSnack();
  if (!snacks.data) return <Loading what="the snack shelf" error={snacks.error} onRetry={() => snacks.refetch()} />;
  const data = snacks.data;
  const photo = (x: SnackRow) => photos[x.name.toLowerCase()];
  return (
    <div className="sa-wrap">
      <div className="sa-subs">
        <div className="sa-seg" role="tablist" aria-label="Snack shelf">
          {([["today", "Today's order"], ["shelf", `Shelf · ${data.shelf.length}`], ["ideas", `Ideas · ${data.suggestions.length}`]] as const).map(([t, label]) => (
            <button key={t} type="button" role="tab" aria-selected={sub === t} onClick={() => replace(t === "today" ? "/admin/office?tab=shelf" : `/admin/office?tab=shelf&sub=${t}`, { scroll: false })}>{label}</button>
          ))}
        </div>
        <span className="m3-small sa-subs-note">Snack picks are anonymous: counts, never names.</span>
      </div>
      {sub === "today" && <TodayOrder data={data} photo={photo} />}
      {sub === "shelf" && <ShelfList data={data} photo={photo} onImages={setBrowse} />}
      {sub === "ideas" && <IdeasList data={data} photo={photo} onImages={setBrowse} />}
      {browse && (
        <SnackImagesSheet itemName={browse} shelfItems={sub === "shelf" ? data.shelf : []} selected={photos}
          onPick={(index, query, itemName) => { setPhotos((p) => ({ ...p, [itemName.toLowerCase()]: { query, index } })); snack(`Previewing fetched photo for ${itemName}`); }}
          onClose={() => setBrowse(null)} />
      )}
    </div>
  );
}

// ---- Today's order ----

function vendorText(data: Snacks, final: boolean, teaAt: string | null) {
  const byId = new Map(data.shelf.map((x) => [x.id, x]));
  const lines = (data.today.picks ?? [])
    .map((p) => ({ x: byId.get(p.itemId)!, n: final ? p.final : p.count }))
    .filter((l) => l.x && l.n > 0).sort((a, b) => b.n - a.n);
  if (!lines.length) return { text: "No snacks today.", lines };
  const total = lines.reduce((a, l) => a + l.n, 0);
  const rupees = lines.reduce((a, l) => a + l.n * (l.x.price ?? 0), 0);
  const unpriced = lines.some((l) => l.x.price === null);
  const text = [
    `Innovin snacks · ${dayLabel(todayIST())}${teaAt ? ` · with the ${teaAt} tea` : ""}`,
    "",
    ...lines.map((l) => `${l.x.name} × ${l.n}${l.x.min && !final ? `  (group deal, ${l.n} of ${l.x.min})` : ""}`),
    "",
    `${total} ${total === 1 ? "item" : "items"} · ₹${rupees.toLocaleString("en-IN")}${unpriced ? " (some prices not set)" : ""}`,
  ].join("\n");
  return { text, lines };
}

function TodayOrder({ data, photo }: { data: Snacks; photo: (x: SnackRow) => Photo | undefined }) {
  const order = useSnackWrite<{ action: "order-placed" | "order-undo" }>("PATCH");
  const extend = useExtendSnackOrder();
  const times = useSnackTimes();
  const snack = useSnack();
  const [copied, setCopied] = useState(false);
  const { today } = data;
  const ordered = today.ordered;
  const byId = new Map(data.shelf.map((x) => [x.id, x]));
  const vendor = vendorText(data, ordered, times.data ? clock(times.data.pmAt) : null);
  const rows = (today.picks ?? []).map((p) => ({ x: byId.get(p.itemId)!, n: ordered ? p.final : p.count, raw: p.count })).filter((r) => r.x && (r.n > 0 || r.raw > 0)).sort((a, b) => b.n - a.n || b.raw - a.raw);
  const maxN = Math.max(1, ...rows.map((r) => Math.max(r.n, r.raw, r.x.min ?? 0)));
  const total = rows.reduce((a, r) => a + r.n, 0);
  const rupees = rows.reduce((a, r) => a + r.n * (r.x.price ?? 0), 0);
  const name = (id: string | null) => (id ? byId.get(id)?.name ?? "removed item" : "nothing");
  const movesFrom = (id: string) => (today.moves ?? []).filter((m) => m.from === id);
  const settled = ordered ? rows.filter((r) => r.x.min).map((r) => {
    const out = movesFrom(r.x.id);
    return out.length ? `${r.x.name}: ${r.raw} of ${r.x.min}, missed → ${out.map((m) => `${name(m.to)} +${m.n}`).join(", ")}` : `${r.x.name}: ${r.raw} of ${r.x.min}, deal on ✓`;
  }) : [];
  // After the cut-off but before Mark ordered: the admin's cue to place it.
  const late = !ordered && !today.open;
  const copy = async () => {
    try { await navigator.clipboard.writeText(vendor.text); setCopied(true); snack("Order copied · paste it to the vendor"); }
    catch { snack("Couldn't copy. Select the text and copy it instead."); }
  };
  useEffect(() => { setCopied(false); }, [vendor.text]);
  return (
    <>
      {late && <div role="alert" className="sa-late"><span aria-hidden="true" />Picks closed at {hm(today.orderAt)}. Place the order with the vendor, then Mark ordered.</div>}
      <div className="sa-order">
        <section aria-labelledby="sa-ord-h" className="m3a-card sa-card">
          <div className="sa-card-top">
            <h2 id="sa-ord-h" className="m3-title">Today&apos;s order</h2>
            {ordered
              ? <span className="m3a-tag" style={{ background: "#CDEBD6", color: "#0B3D1F" }}>Ordered{today.orderedAt ? ` at ${clockIST(today.orderedAt)}` : ""}</span>
              : <span className="m3a-tag" style={{ background: "#FFDDB0", color: "#4A2800" }}>Goes in at {hm(today.orderAt)}</span>}
          </div>
          {rows.length > 0 && <span className="sa-sum">{total} {total === 1 ? "snack" : "snacks"} · ₹{rupees.toLocaleString("en-IN")}{ordered ? " · final" : " so far"}</span>}
          {rows.map((r) => {
            const deal = !!r.x.min && !ordered, met = deal && r.raw >= (r.x.min ?? 0);
            const out = movesFrom(r.x.id);
            return (
              <div key={r.x.id} className="sa-pick">
                <div className="sa-pick-top">
                  <Thumb x={r.x} photo={photo(r.x)} size={32} />
                  <b>{r.x.name}{r.x.offToday && <span className="sa-pick-tag">off today</span>}{deal && <span className="sa-pick-tag" data-on={met || undefined}>{met ? "Group deal on ✓" : `${r.raw} of ${r.x.min} · needs ${(r.x.min ?? 0) - r.raw} more`}</span>}</b>
                  <span className="sa-pick-n">{r.n}</span>
                </div>
                <div className="sa-pick-bar" aria-hidden="true">
                  <span style={{ width: `${Math.round((r.n / maxN) * 100)}%` }} data-tone={deal ? (met ? "on" : "short") : undefined} />
                  {deal && <i style={{ left: `${Math.round(((r.x.min ?? 0) / maxN) * 100)}%` }} />}
                </div>
                {deal && <span className="sa-pick-line" data-on={met || undefined}>{met ? `Reached ${r.x.min}. Orders as a group deal.` : `If it stays under ${r.x.min}, ${r.raw} ${r.raw === 1 ? "person gets their backup" : "people get their backups"}${out.length ? ` (${out.map((m) => `${name(m.to)} ${m.n}`).join(", ")})` : ""}.`}</span>}
              </div>
            );
          })}
          {rows.length === 0 && <div className="sa-none"><Cookie size={18} aria-hidden="true" /><span className="m3-small">No snack picks today yet.</span></div>}
          {settled.length > 0 && <div className="sa-settled"><b>Group deals settled</b>{settled.map((t) => <span key={t}>{t}</span>)}</div>}
          <div className="sa-acts">
            {!ordered && (
              <>
                <button type="button" className="m3-btn m3-btn-filled" disabled={order.isPending} onClick={() => order.mutate({ action: "order-placed" }, { onSuccess: () => snack(rows.some((r) => r.x.min) ? "Marked ordered · group deals settled, backups moved" : "Marked ordered"), onError: (e) => snack(e.message) })}>Mark ordered</button>
                <button type="button" className="m3-btn m3-btn-tonal" disabled={extend.isPending} onClick={() => extend.mutate({ minutes: 30 }, { onSuccess: (t) => snack(`Cutoff extended to ${hm(t.orderAt)}`), onError: (e) => snack(e.message) })}>Extend +30m</button>
                <button type="button" className="m3-btn m3-btn-outlined" disabled={extend.isPending} onClick={() => extend.mutate({ minutes: 60 }, { onSuccess: (t) => snack(`Cutoff extended to ${hm(t.orderAt)}`), onError: (e) => snack(e.message) })}>Extend +1h</button>
              </>
            )}
            {today.canUndo && <button type="button" className="m3-btn m3-btn-text" disabled={order.isPending} onClick={() => order.mutate({ action: "order-undo" }, { onSuccess: () => snack("Order mark removed · picks back as they were"), onError: (e) => snack(e.message) })}>Undo ordered</button>}
          </div>
          <span className="m3-small">{ordered ? "Members now see what they're getting." : "Mark ordered closes picks and settles group deals."}</span>
        </section>
        <section aria-labelledby="sa-vendor-h" className="m3a-card sa-card">
          <div className="sa-card-top">
            <h2 id="sa-vendor-h" className="m3-title">For the vendor</h2>
            <button type="button" className={`m3-btn ${copied ? "m3-btn-tonal" : "m3-btn-filled"}`} disabled={!vendor.lines.length} onClick={() => void copy()}>{copied ? "Copied ✓" : "Copy order"}</button>
          </div>
          <pre className="sa-vendor">{vendor.text}</pre>
          <span className="m3-small">{ordered ? "Final list: group deals settled and backups added." : "Live list. Mark ordered first to settle group deals before you send it."}</span>
        </section>
      </div>
    </>
  );
}

// ---- Shelf ----

function ShelfList({ data, photo, onImages }: { data: Snacks; photo: (x: SnackRow) => Photo | undefined; onImages: (name: string) => void }) {
  const toggle = useSnackWrite<{ id: string; action: "today"; on: boolean }>("PATCH");
  const remove = useSnackWrite<{ id: string; action: "remove" }>("PATCH");
  const snack = useSnack();
  const [q, setQ] = useState("");
  const [sec, setSec] = useState<SnackSection | "other" | "all">("all");
  const [offOnly, setOffOnly] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const needle = q.trim().toLowerCase();
  const keys = [...SNACK_SECTIONS, "other"] as const;
  const shown = data.shelf.filter((x) => (sec === "all" || (x.section ?? "other") === sec) && (!needle || x.name.toLowerCase().includes(needle)) && (!offOnly || x.offToday));
  const groups = keys.map((k) => ({ k, items: shown.filter((x) => (x.section ?? "other") === k) })).filter((g) => g.items.length);
  const current = editing && editing !== "new" ? data.shelf.find((x) => x.id === editing) ?? null : null;
  // The item went (another admin removed it): close its editor rather than turn it into "Add".
  if (editing && editing !== "new" && !current) setEditing(null);
  // The editor's ‹ k / j › walk the rows in the order shown.
  const flat = groups.flatMap((g) => g.items);
  const at = current ? flat.findIndex((x) => x.id === current.id) : -1;
  const flip = (x: SnackRow) => toggle.mutate({ id: x.id, action: "today", on: x.offToday }, { onSuccess: () => snack(`${x.name} ${x.offToday ? "back on" : "off"} today's menu`), onError: (e) => snack(e.message) });
  return (
    <section aria-label="Shelf" className="m3a-card m3a-flush sa-shelf">
      <div className="sa-tools">
        <input className="m3a-field sa-find" placeholder="Find a snack" aria-label="Find a snack" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="sa-chips" role="group" aria-label="Section">
          {(["all", ...keys] as const).map((k) => (
            <button key={k} type="button" className="m3a-chip" aria-pressed={sec === k} onClick={() => setSec(k)}>
              {k === "all" ? `All · ${data.shelf.length}` : `${SECTION_LABEL[k]} · ${data.shelf.filter((x) => (x.section ?? "other") === k).length}`}
            </button>
          ))}
          <button type="button" className="m3a-chip" aria-pressed={offOnly} onClick={() => setOffOnly(!offOnly)}>Off today · {data.shelf.filter((x) => x.offToday).length}</button>
        </div>
        <button type="button" className="m3-btn m3-btn-filled sa-add" onClick={() => setEditing("new")}>+ Add item</button>
      </div>
      <div className="sa-row sa-row-head m3-small" aria-hidden="true"><span /><b>Item</b><b>Section</b><b>Price</b><b>Veg</b><b>Group deal</b><b>Today</b><span /></div>
      {groups.map((g) => (
        <div key={g.k} role="list" aria-label={SECTION_LABEL[g.k]}>
          <div className="sa-group">{SECTION_LABEL[g.k]}</div>
          {g.items.map((x) => (
            <div key={x.id} role="listitem" className="sa-row" data-off={x.offToday || undefined}>
              <button type="button" className="sa-photo" title="Change photo" aria-label={`Fetch possible images for ${x.name}`} onClick={() => onImages(x.name)}><Thumb x={x} photo={photo(x)} size={40} /></button>
              <button type="button" className="sa-row-name" onClick={() => setEditing(x.id)} aria-label={`Edit ${x.name}`}>
                <b>{x.name}</b>
                <span className="m3-small">{[x.price !== null ? `₹${x.price}` : null, x.min ? `Group deal of ${x.min}` : null, x.note || null].filter(Boolean).join(" · ") || "Tap to add a price and section"}</span>
              </button>
              <span className="m3-small sa-desk">{x.section ? SECTION_LABEL[x.section] : "Other"}</span>
              <span className="sa-desk sa-price">{x.price !== null ? `₹${x.price}` : "—"}</span>
              <span className="sa-desk"><span className="sa-veg" data-veg={x.veg} role="img" aria-label={x.veg ? "Veg" : "Non-veg"}><i /></span></span>
              <span className="m3-small sa-desk" data-deal={!!x.min || undefined}>{x.min ? `Min ${x.min}` : "—"}</span>
              <span className="sa-today"><span className="vh" id={`sa-on-${x.id}`}>{x.name} on today&apos;s menu</span><Switch on={!x.offToday} onToggle={() => flip(x)} labelledBy={`sa-on-${x.id}`} disabled={toggle.isPending} /></span>
              <button type="button" className="m3-btn m3-btn-text sa-desk sa-hov sa-remove" aria-label={`Remove ${x.name}`} disabled={remove.isPending}
                onClick={() => remove.mutate({ id: x.id, action: "remove" }, { onSuccess: () => snack(`${x.name} taken off the shelf`), onError: (e) => snack(e.message) })}>Remove</button>
            </div>
          ))}
        </div>
      ))}
      {groups.length === 0 && <p className="m3-body sa-empty">{data.shelf.length ? "Nothing matches. Clear the search or filters." : "The shelf is empty."}</p>}
      <div className="m3-small sa-foot">{data.shelf.length} items · {data.shelf.filter((x) => !x.offToday).length} on today · {data.shelf.filter((x) => x.min).length} group deals · click a row to edit, j / k to move</div>
      {editing && <Editor key={editing} item={current} shelf={data.shelf} photo={current ? photo(current) : undefined} onImages={onImages} onClose={() => setEditing(null)}
        pos={at >= 0 ? { n: at + 1, of: flat.length } : null}
        onMove={(d) => { const next = flat[at + d]; if (at >= 0 && next) setEditing(next.id); }} />}
    </section>
  );
}

function Stepper({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; format: (n: number) => string }) {
  return (
    <span className="sa-step" role="group" aria-label={label}>
      <button type="button" aria-label={`Less ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <output aria-live="polite">{format(value)}</output>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>+</button>
    </span>
  );
}

function Editor({ item, shelf, photo, onImages, onClose, pos, onMove }: {
  item: SnackRow | null; shelf: SnackRow[]; photo?: Photo; onImages: (name: string) => void; onClose: () => void;
  pos: { n: number; of: number } | null; onMove: (d: 1 | -1) => void;
}) {
  const edit = useSnackWrite<{ id: string; action: "edit" } & ReturnType<typeof body>>("PATCH");
  const add = useSnackWrite<{ shelf: true } & ReturnType<typeof body>>("POST");
  const act = useSnackWrite<{ id: string; action: "remove" } | { id: string; action: "today"; on: boolean }>("PATCH");
  const snack = useSnack();
  const [f, setF] = useState<Fields>(item ? fieldsOf(item) : blank);
  const [saved, setSaved] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const name = f.name.trim();
  const isDup = (n: string) => !!n && shelf.some((x) => x.id !== item?.id && x.name.toLowerCase() === n.toLowerCase());
  const dup = isDup(name);
  const busy = edit.isPending || add.isPending || act.isPending;

  // Editing saves as you go (as drawn: "Saved ✓"): switches, chips and steppers at once, typing
  // after a pause. A pending change is sent when the panel closes or moves to another item.
  const pending = useRef<Fields | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ item, isDup, edit, snack });
  latest.current = { item, isDup, edit, snack };
  // One save in flight at a time, so saves land in the order they were made.
  const inFlight = useRef(false);
  const flush = useRef(function send() {
    clearTimeout(timer.current);
    if (inFlight.current) return;
    const v = pending.current, { item: it, isDup: dupOf, edit: ed, snack: say } = latest.current;
    pending.current = null;
    if (!v || !it) return;
    const n = v.name.trim();
    if (!n || dupOf(n) || JSON.stringify(body(v)) === JSON.stringify(body(fieldsOf(it)))) return;
    inFlight.current = true;
    ed.mutateAsync({ id: it.id, action: "edit", ...body(v) })
      .then(() => { if (!pending.current) setSaved(true); }, (e: Error) => say(e.message))
      .finally(() => { inFlight.current = false; if (pending.current) send(); });
  }).current;
  const set = (p: Partial<Fields>, typing = false) => {
    const next = { ...f, ...p };
    setF(next);
    if (!item) return;
    setSaved(false);
    pending.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, typing ? 600 : 0);
  };
  const add1 = () => {
    if (!name || dup || busy) return;
    add.mutate({ shelf: true, ...body(f) }, { onSuccess: () => { snack(`${name} added to the shelf`); onClose(); }, onError: (e: Error) => snack(e.message) });
  };

  const keys = useRef({ onClose, onMove });
  keys.current = { onClose, onMove };
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return keys.current.onClose();
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "j") keys.current.onMove(1);
      if (e.key === "k") keys.current.onMove(-1);
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); flush(); prev?.focus(); };
  }, [flush]);
  const preview = { ...(item ?? { id: "new", name, note: "", orderedAt: null, votes: 0, mine: false, offToday: false, price: null, section: null, veg: true, emoji: null, min: null }), section: f.section, emoji: f.emoji || null };
  return (
    <div className="m3 sa-ed-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside ref={panel} tabIndex={-1} className="sa-ed" role="dialog" aria-modal="true" aria-labelledby="sa-ed-h">
        <div className="sa-ed-top">
          <h2 id="sa-ed-h">{item ? "Edit item" : "Add to the shelf"}</h2>
          {item && <span className="sa-saved" role="status">{saved && !edit.isPending ? "Saved ✓" : edit.isPending ? "Saving…" : ""}</span>}
          <button type="button" className="m3-btn m3-btn-text" onClick={onClose}>Esc ✕</button>
        </div>
        {item && pos && (
          <div className="sa-ed-nav">
            <button type="button" className="sa-nav-btn" aria-label="Previous item (k)" disabled={pos.n <= 1} onClick={() => onMove(-1)}>‹ k</button>
            <button type="button" className="sa-nav-btn" aria-label="Next item (j)" disabled={pos.n >= pos.of} onClick={() => onMove(1)}>j ›</button>
            <span className="m3-small">{pos.n} of {pos.of}</span>
          </div>
        )}
        <div className="sa-ed-photo">
          <SnackThumb name={photo?.query ?? (name || "snack")} index={photo?.index ?? 0} size={84} radius={20} emoji={preview.emoji} bg={tint(preview)} />
          <button type="button" className="m3-btn m3-btn-tonal" disabled={!name} onClick={() => onImages(name)}>Change photo</button>
        </div>
        <label className="m3a-fcol"><span className="sa-lbl-row"><span className="m3a-lbl">Name</span><span className="m3-small">{f.name.length}/60</span></span>
          <input className="m3a-field" maxLength={60} value={f.name} placeholder="Roasted chana" onChange={(e) => set({ name: e.target.value }, true)} /></label>
        {dup && <span role="alert" className="m3a-alert">That&apos;s already on the shelf.</span>}
        {item && !name && <span role="alert" className="m3a-alert">Give it a name to save your changes.</span>}
        <div className="m3a-fcol"><span className="m3a-lbl" id="sa-sec-l">Section</span>
          <div className="sa-chips" role="group" aria-labelledby="sa-sec-l">
            {[...SNACK_SECTIONS, null].map((k) => <button key={k ?? "other"} type="button" className="m3a-chip" aria-pressed={f.section === k} onClick={() => set({ section: k })}>{SECTION_LABEL[k ?? "other"]}</button>)}
          </div>
        </div>
        <div className="sa-ed-pair">
          <div className="m3a-fcol"><span className="m3a-lbl">Price</span>
            {f.price === null
              ? <button type="button" className="m3-btn m3-btn-outlined" onClick={() => set({ price: 20 })}>Set a price</button>
              : <Stepper label="Price" value={f.price} min={5} max={2000} step={5} onChange={(n) => set({ price: n })} format={(n) => `₹${n}`} />}
          </div>
          <div className="m3a-fcol"><span className="m3a-lbl" id="sa-veg-l">Type</span>
            <div className="m3a-seg" role="radiogroup" aria-labelledby="sa-veg-l">
              <button type="button" role="radio" aria-checked={f.veg} onClick={() => set({ veg: true })}>Veg</button>
              <button type="button" role="radio" aria-checked={!f.veg} onClick={() => set({ veg: false })}>Non-veg</button>
            </div>
          </div>
        </div>
        {f.price !== null && f.price > SNACK_BUDGET && <span className="sa-over">Over ₹{SNACK_BUDGET} a head: members can still pick it; the company covers up to ₹{SNACK_BUDGET}.</span>}
        <label className="m3a-fcol"><span className="sa-lbl-row"><span className="m3a-lbl">Short note</span><span className="m3-small">{f.note.length}/60</span></span>
          <input className="m3a-field" maxLength={60} value={f.note} placeholder="Two pieces with green chutney" onChange={(e) => set({ note: e.target.value }, true)} /></label>
        <label className="m3a-fcol"><span className="m3a-lbl">Emoji, when there&apos;s no photo</span>
          <input className="m3a-field sa-emoji" maxLength={8} value={f.emoji} placeholder="🥟" onChange={(e) => set({ emoji: e.target.value }, true)} /></label>
        <div className="sa-ed-deal">
          <div className="sa-ed-switch"><span><b id="sa-deal-l">Group deal</b><span className="m3-small">Only ordered if enough people pick it. Pickers choose a backup.</span></span>
            <Switch on={f.min !== null} onToggle={() => set({ min: f.min === null ? 5 : null })} labelledBy="sa-deal-l" /></div>
          {f.min !== null && <div className="sa-ed-min"><span>Minimum picks</span><Stepper label="Minimum picks" value={f.min} min={2} max={50} step={1} onChange={(n) => set({ min: n })} format={String} /></div>}
        </div>
        {item && (
          <div className="sa-ed-switch"><span><b id="sa-today-l">On today&apos;s menu</b><span className="m3-small">Off hides it for today only.</span></span>
            <Switch on={!item.offToday} disabled={busy} labelledBy="sa-today-l" onToggle={() => act.mutate({ id: item.id, action: "today", on: item.offToday }, { onSuccess: () => snack(`${item.name} ${item.offToday ? "back on" : "off"} today's menu`), onError: (e) => snack(e.message) })} /></div>
        )}
        <div className="sa-ed-acts">
          {item && <button type="button" className="m3-btn m3-btn-text sa-remove" disabled={busy} onClick={() => { pending.current = null; clearTimeout(timer.current); act.mutate({ id: item.id, action: "remove" }, { onSuccess: () => { snack(`${item.name} taken off the shelf`); onClose(); }, onError: (e) => snack(e.message) }); }}>Remove from shelf</button>}
          <span style={{ flex: 1 }} />
          {!item && <button type="button" className="m3-btn m3-btn-filled" disabled={!name || dup || busy} onClick={add1}>Add to shelf</button>}
        </div>
      </aside>
    </div>
  );
}

// ---- Ideas ----

function IdeasList({ data, photo, onImages }: { data: Snacks; photo: (x: SnackRow) => Photo | undefined; onImages: (name: string) => void }) {
  const act = useSnackWrite<{ id: string; action: "add" | "dismiss" }>("PATCH");
  const snack = useSnack();
  const run = (id: string, action: "add" | "dismiss", ok: string) => act.mutate({ id, action }, { onSuccess: () => snack(ok), onError: (e) => snack(e.message) });
  return (
    <section aria-labelledby="sa-ideas-h" className="m3a-card m3a-flush sa-ideas">
      <h2 id="sa-ideas-h" className="m3-title">Ideas from members</h2>
      <span className="m3-small">Members suggest snacks and vote with ▲. Votes are counts only.</span>
      <ul className="m3a-list">
        {data.suggestions.map((x) => (
          <li key={x.id} className="sa-idea">
            <Thumb x={x} photo={photo(x)} size={38} />
            <span className="sa-idea-name"><b>{x.name}</b></span>
            <span className="sa-idea-votes"><span aria-hidden="true">+{x.votes}</span><span className="vh">{x.votes} {x.votes === 1 ? "person asked" : "people asked"} for this</span></span>
            <button type="button" className="m3-btn m3-btn-text" aria-label={`Fetch possible images for ${x.name}`} onClick={() => onImages(x.name)}>Images</button>
            <button type="button" className="m3-btn m3-btn-tonal" aria-label={`Add ${x.name} to the shelf`} disabled={act.isPending} onClick={() => run(x.id, "add", `${x.name} added to the shelf`)}>Add to shelf</button>
            <button type="button" className="m3-btn m3-btn-text" aria-label={`Dismiss ${x.name}`} disabled={act.isPending} onClick={() => run(x.id, "dismiss", `${x.name} dismissed`)}>Dismiss</button>
          </li>
        ))}
      </ul>
      {data.suggestions.length === 0 && <p className="m3-body sa-empty">No new suggestions.</p>}
    </section>
  );
}
