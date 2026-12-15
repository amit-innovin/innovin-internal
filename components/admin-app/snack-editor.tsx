"use client";
// Admin › Office › Snack shelf: an item's menu fields (design AdminOffice, the shelf editor):
// name, section, price, veg or not, a short note, and whether it's on today's menu.
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Sheet } from "@/components/m3/sheet";
import { SnackThumb } from "@/components/snacks/snack-images";
import { useSnackWrite, type SnackRow, type SnackSection } from "@/lib/queries";
import { SNACK_SECTIONS } from "@/lib/snacks-rules";

export type SnackEdit = { id: string; action: "edit"; name?: string; note?: string; section?: SnackSection | null; priceRupees?: number | null; veg?: boolean | null; offToday?: boolean };

// "Savoury · ₹20 · Veg · Off today", or what's still missing.
export function menuLine(x: Pick<SnackRow, "section" | "priceRupees" | "veg" | "offToday">) {
  const parts = [
    x.section ? SNACK_SECTIONS.find(([k]) => k === x.section)?.[1] : "No section",
    x.priceRupees !== null ? `₹${x.priceRupees}` : "No price",
    x.veg === null ? null : x.veg ? "Veg" : "Non-veg",
    x.offToday ? "Off today" : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

export function SnackEditor({ item, cover, onClose, onSaved, onRemove }: { item: SnackRow; cover: number; onClose: () => void; onSaved: (msg: string) => void; onRemove: () => void }) {
  const save = useSnackWrite<SnackEdit>("PATCH");
  const [name, setName] = useState(item.name);
  const [note, setNote] = useState(item.note);
  const [section, setSection] = useState<SnackSection | null>(item.section);
  const [price, setPrice] = useState(item.priceRupees === null ? "" : String(item.priceRupees));
  const [veg, setVeg] = useState<boolean | null>(item.veg);
  const [onMenu, setOnMenu] = useState(!item.offToday);
  const [error, setError] = useState("");
  const rupees = price === "" ? null : Number(price);
  const step = (d: number) => setPrice(String(Math.max(0, Math.min(1000, (rupees ?? 0) + d))));
  const valid = name.trim().length > 0 && name.trim().length <= 60 && note.length <= 60 && (rupees === null || (Number.isInteger(rupees) && rupees <= 1000));

  const submit = () => {
    setError("");
    save.mutate(
      { id: item.id, action: "edit", name: name.trim(), note: note.trim(), section, priceRupees: rupees, veg, offToday: !onMenu },
      { onSuccess: () => { onSaved(`${name.trim()} saved`); onClose(); }, onError: (e) => setError(e.message) },
    );
  };

  return (
    <Sheet open onClose={onClose} label={`Edit ${item.name}`}>
      <form className="se-form" onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <SnackThumb name={item.name} size={48} radius={14} />
          <h2 className="m3-title" style={{ margin: 0, fontSize: 20 }}>{item.name}</h2>
        </div>

        <div className="m3a-fcol">
          <label htmlFor="se-name" className="m3a-lbl">Name <span className="se-count">{name.length}/60</span></label>
          <input id="se-name" className="m3a-field" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <fieldset className="se-set">
          <legend className="m3a-lbl">Section</legend>
          <div className="se-chips">
            {SNACK_SECTIONS.map(([k, label]) => (
              <button key={k} type="button" className="se-chip" aria-pressed={section === k} onClick={() => setSection(section === k ? null : k)}>{label}</button>
            ))}
          </div>
        </fieldset>

        <div className="m3a-fcol">
          <label htmlFor="se-price" className="m3a-lbl">Price</label>
          <div className="se-price">
            <button type="button" className="se-step" aria-label="₹5 less" onClick={() => step(-5)}><Minus size={16} aria-hidden="true" /></button>
            <span className="se-rupee" aria-hidden="true">₹</span>
            <input id="se-price" className="m3a-field se-price-in" inputMode="numeric" placeholder="—" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, "").slice(0, 4))} />
            <button type="button" className="se-step" aria-label="₹5 more" onClick={() => step(5)}><Plus size={16} aria-hidden="true" /></button>
          </div>
          {rupees !== null && rupees > cover && <span role="note" className="se-warn">Over ₹{cover} a head: members can still pick it; the company covers up to ₹{cover}.</span>}
        </div>

        <fieldset className="se-set">
          <legend className="m3a-lbl">Type</legend>
          <div className="se-chips">
            <button type="button" className="se-chip" aria-pressed={veg === true} onClick={() => setVeg(veg === true ? null : true)}><span className="se-veg" style={{ borderColor: "#2E7D4F" }}><i style={{ background: "#2E7D4F" }} /></span>Veg</button>
            <button type="button" className="se-chip" aria-pressed={veg === false} onClick={() => setVeg(veg === false ? null : false)}><span className="se-veg" style={{ borderColor: "#B3261E" }}><i style={{ background: "#B3261E" }} /></span>Non-veg</button>
          </div>
        </fieldset>

        <div className="m3a-fcol">
          <label htmlFor="se-note" className="m3a-lbl">Short note <span className="se-count">{note.length}/60</span></label>
          <input id="se-note" className="m3a-field" maxLength={60} placeholder="Two pieces with green chutney" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <label className="se-switch">
          <span style={{ flex: 1, display: "flex", flexDirection: "column" }}><b>On today&apos;s menu</b><span className="m3-small">Off hides it for today only.</span></span>
          <input type="checkbox" role="switch" checked={onMenu} onChange={(e) => setOnMenu(e.target.checked)} />
        </label>

        {error && <p role="alert" className="m3a-alert" style={{ margin: 0 }}>{error}</p>}
        <div className="se-actions">
          <button type="button" className="m3-btn m3-btn-text" style={{ color: "var(--m3-error)", marginRight: "auto" }} onClick={() => { onRemove(); onClose(); }}>Remove from shelf</button>
          <button type="button" className="m3-btn m3-btn-text" onClick={onClose}>Cancel</button>
          <button type="submit" className="m3-btn m3-btn-filled" disabled={!valid || save.isPending}>Save</button>
        </div>
      </form>
    </Sheet>
  );
}
