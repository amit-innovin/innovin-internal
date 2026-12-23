"use client";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { PhotoViewer, photoSets } from "@/components/devices/device-photos";
import { dayOnly, DeviceTile, first, STATUS_LABEL, Tag, tagOf, whereLine } from "@/components/devices/device-ui";
import { useHeldSend } from "@/lib/actions";
import { inShow, matches, needsAttention, overdueFirst, type DeviceShow } from "@/lib/devices";
import { useAdminDeviceAction, useAdminDevices, type AdminDevice, type AdminDevices } from "@/lib/queries";
import { DevicePanel, type Held } from "./devices-panel";
import { isTyping, useWide } from "./inbox";
import { Loading, PageHead } from "./ui";

// Admin › Devices (board AdminDevices): add company devices, name the accountable owner (they
// accept in the member app), see who has each one, remind people, set the status, check one back
// in, and read its history with photos. The filter and the open device live in the address.

const SHOWS: [DeviceShow, string][] = [["all", "All"], ["out", "With someone"], ["free", "Available"], ["overdue", "Overdue"], ["attn", "Needs attention"]];
type Form = { name: string; model: string; serial: string; team: string; ownerEmail: string };
const EMPTY: Form = { name: "", model: "", serial: "", team: "", ownerEmail: "" };

function AddDevice({ people, onAdded, onCancel }: { people: { email: string; name: string }[]; onAdded: (name: string) => void; onCancel: () => void }) {
  const act = useAdminDeviceAction();
  const [f, setF] = useState<Form>(EMPTY);
  const owner = people.find((p) => p.email === f.ownerEmail);
  const field = (k: keyof Form, label: string, placeholder: string, wide?: boolean) => (
    <label className="dv-afield" style={wide ? { gridColumn: "span 2" } : undefined}><span className="dv-lbl">{label}</span>
      <input className="m3a-field" maxLength={60} placeholder={placeholder} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <section className="dv-addcard" aria-labelledby="dv-add-h">
      <b id="dv-add-h" style={{ fontSize: 17 }}>Add a company device</b>
      <div className="dv-add-grid">
        {field("name", "Name", "iPhone 15 – QA", true)}
        {field("model", "Model (optional)", "iPhone 15, 128 GB")}
        {field("serial", "Serial or IMEI (optional)", "F2LXXXXXXX")}
        {field("team", "Team (optional)", "QA")}
        <label className="dv-afield"><span className="dv-lbl">Owner (accountable)</span>
          <select className="m3a-field" value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })}>
            <option value="">Choose later</option>
            {people.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
          </select></label>
      </div>
      <span className="m3-small">{owner ? `${first(owner.name)} gets asked to accept it in the app, with 4 condition photos.` : "You can name an owner later. They accept it in the app."}</span>
      <div className="dv-add-foot">
        <button type="button" className="m3-btn m3-btn-text" onClick={onCancel}>Cancel</button>
        <button type="button" className="m3-btn m3-btn-filled" disabled={!f.name.trim() || act.isPending}
          onClick={() => act.mutate({ action: "add", ...f, name: f.name.trim() }, {
            onSuccess: () => { toast(`${f.name.trim()} added${owner ? `; asking ${first(owner.name)} to accept it` : ""}`); onAdded(f.name.trim()); },
            onError: (e) => toast.error(e.message),
          })}>Add device</button>
      </div>
    </section>
  );
}

// Owner, status, check-in and reminders: held 5 s with Undo, the list showing the change at once.
function useHold() {
  const patch = (d: AdminDevices | undefined, id: string, f: (x: AdminDevice) => AdminDevice) => d && { ...d, devices: d.devices.map((x) => (x.id === id ? f(x) : x)) };
  return useHeldSend<Held, AdminDevices>({
    feature: "admin_devices",
    // Owner and reminder holds replace each other (the last pick wins). Each status gets its own
    // key, so "Damaged" then "Mark repaired" both reach the history, in order.
    key: (h) => `device-${h.kind}-${h.kind === "remind" ? h.what : h.kind === "status" ? h.status : ""}-${h.d.id}`,
    request: (h) => ({
      url: "/api/admin/devices", method: "POST",
      json: h.kind === "owner" ? { action: "set-owner", id: h.d.id, ownerEmail: h.email }
        : h.kind === "status" ? { action: "status", id: h.d.id, status: h.status, note: h.note }
        : h.kind === "checkin" ? { action: "return", id: h.d.id, note: "Checked in by an admin" }
        : { action: "remind", id: h.d.id, what: h.what },
    }),
    message: (h) => h.kind === "owner" ? (h.email ? `Owner set · asking ${first(h.name)} to accept it in the app…` : "Owner removed")
      : h.kind === "status" ? (h.status === h.d.status ? "Note saved" : h.status === "ok" && h.note === "found" ? `${h.d.name} found · back to OK` : h.status === "ok" && h.note === "repaired" ? `${h.d.name} repaired · back to OK` : `${h.d.name} marked ${STATUS_LABEL[h.status]}`)
      : h.kind === "checkin" ? `${h.d.name} checked in`
      : h.what === "return" ? `Reminding ${first(h.d.holder?.name ?? "them")} to return ${h.d.name}…` : `Reminding ${first(h.d.owner?.name ?? "them")} to accept ${h.d.name}…`,
    queryKey: ["admin", "devices"],
    apply: (data, h) => patch(data, h.d.id, (x) =>
      h.kind === "owner" ? { ...x, owner: h.email ? { email: h.email, name: first(h.name), accepted: false } : null, askedAt: h.email ? new Date().toISOString() : null }
        : h.kind === "status" ? { ...x, status: h.status }
        : h.kind === "checkin" ? { ...x, holder: null, lastReturn: { name: "you", at: new Date().toISOString() } }
        : { ...x, remindedToday: { ...x.remindedToday, [h.what]: true } }),
  });
}

export function DevicesAdmin() {
  const q = useAdminDevices();
  const wide = useWide();
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const hold = useHold();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [viewer, setViewer] = useState<{ id: string; set: string; photo: string } | null>(null);
  const show = SHOWS.find(([k]) => k === params.get("show"))?.[0] ?? "all";
  const openId = params.get("device");

  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    replace(`/admin/devices${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const all = useMemo(() => q.data?.devices ?? [], [q.data]);
  const people = q.data?.people ?? [];
  const company = useMemo(() => overdueFirst(all.filter((d) => d.kind === "company" && inShow(d, show) && matches(d, search))), [all, show, search]);
  // Personal devices show under All and Needs attention (e.g. a stolen phone marked lost).
  const personal = useMemo(() => all.filter((d) => d.kind === "personal" && (show === "all" || (show === "attn" && needsAttention(d))) && matches(d, search)), [all, show, search]);
  const order = useMemo(() => [...company, ...personal], [company, personal]);
  const open = all.find((d) => d.id === openId) ?? null;
  const counts = { overdue: all.filter((d) => d.holder?.overdue).length, attn: all.filter(needsAttention).length };
  const viewerDevice = viewer ? all.find((d) => d.id === viewer.id) ?? null : null;

  // j / k move through the list. Never while typing, in a dialog or a sheet, or with a modifier held.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || isTyping(e.target)) return;
      if (document.querySelector(".m3-sheet-wrap, .dv-viewer")) return;
      if (e.key === "Escape" && adding) { setAdding(false); e.preventDefault(); return; }
      if ((e.key !== "j" && e.key !== "k") || !order.length) return;
      const i = order.findIndex((d) => d.id === openId);
      const next = order[i < 0 ? 0 : Math.max(0, Math.min(order.length - 1, i + (e.key === "j" ? 1 : -1)))];
      setParams({ device: next.id });
      e.preventDefault();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  });

  // The header tools sit beside the title on desktop and in a row under it on phones (the phone
  // layout isn't drawn); only one copy is ever displayed.
  const tools = (cls: string) => (
    <span className={cls}>
      <label className="dv-search dv-search-admin"><span aria-hidden="true">🔍</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, serial, team, person" aria-label="Search name, serial, team, person" /></label>
      <button type="button" className={`m3-btn ${adding ? "m3-btn-tonal" : "m3-btn-filled"}`} style={{ height: 40 }} onClick={() => setAdding(!adding)}>{adding ? "Close form" : "+ Add device"}</button>
    </span>
  );
  const head = (
    <>
      <PageHead title="Devices" eyebrow="Admin · Office" action={tools("dv-head-tools")} />
      {tools("dv-head-tools dv-phone-tools td-phone-only")}
    </>
  );
  if (!q.data) return <>{head}<Loading what="devices" error={q.error} onRetry={() => q.refetch()} /></>;

  const row = (d: AdminDevice) => {
    const t = tagOf(d, true);
    const w = whereLine(d);
    const late = !!d.holder?.overdue;
    return (
      <div key={d.id} role="listitem" className="dv-arow" data-late={late ? "" : undefined} aria-current={d.id === openId ? "true" : undefined}>
        <button type="button" className="dv-drow-open" aria-label={d.name} onClick={() => setParams({ device: d.id })} />
        <DeviceTile d={d} size={d.kind === "personal" ? 34 : 38} />
        <span className="dv-arow-text">
          <span className="dv-arow-name"><b>{d.name}</b><Tag t={t} /></span>
          {d.kind === "company" ? (
            <>
              <span className="dv-where" data-tone={w.tone}>{w.text}</span>
              <span className="m3-small">{d.owner ? `Owner ${d.owner.name}${d.owner.accepted ? "" : " (not accepted)"}` : "No owner"}</span>
            </>
          ) : <span className="m3-small">Personal · {d.owner?.name ?? ""}{d.model ? ` · ${d.model}` : ""} · registered {dayOnly(d.createdAt)}</span>}
        </span>
        {late && d.holder && (
          <button type="button" className="m3-btn dv-sm dv-remind" data-done={d.remindedToday.return ? "" : undefined} disabled={d.remindedToday.return}
            onClick={() => hold({ kind: "remind", d, what: "return" })}>{d.remindedToday.return ? "Reminded" : `Remind ${first(d.holder.name)}`}</button>
        )}
        <span className="dv-chev" aria-hidden="true">›</span>
      </div>
    );
  };

  const filtered = !!search.trim() || show !== "all";
  return (
    <>
      {head}
      <div className="dv-admin">
        <section className="dv-admin-left">
          {adding && <AddDevice people={people} onCancel={() => setAdding(false)} onAdded={(name) => {
            setAdding(false);
            void q.refetch().then((r) => { const d = r.data?.devices.find((x) => x.name === name && x.kind === "company"); if (d) setParams({ device: d.id }); });
          }} />}
          <div className="dv-chips" role="group" aria-label="Show">
            {SHOWS.map(([k, label]) => (
              <button key={k} type="button" className="cl-chip" aria-pressed={show === k} onClick={() => setParams({ show: k === "all" ? null : k })}>
                {label}{k === "overdue" ? ` ${counts.overdue}` : k === "attn" ? ` ${counts.attn}` : ""}
              </button>
            ))}
          </div>
          <div className="dv-acard">
            <div className="dv-acard-head"><b>Company devices</b>{wide && <span className="m3-small"><kbd>j</kbd> <kbd>k</kbd> move</span>}</div>
            <div role="list" aria-label="Company devices">{company.map(row)}</div>
            {company.length === 0 && <p className="dv-none-in">{filtered ? `No company devices match${search.trim() ? ` “${search.trim()}”` : " this filter"}.` : "No company devices yet."}</p>}
            <div className="dv-acard-head dv-acard-sep"><b>Personal devices (BYOD)</b></div>
            <div role="list" aria-label="Personal devices">{personal.map(row)}</div>
            {personal.length === 0 && <p className="dv-none-in">{filtered ? "No personal devices match." : "Nobody has registered one yet."}</p>}
          </div>
        </section>
        {open ? (
          <DevicePanel key={open.id} d={open} people={people} hold={hold} onClose={() => setParams({ device: null })} onPhoto={(set, photo) => setViewer({ id: open.id, set, photo })} />
        ) : wide && (
          <div className="dv-pick">
            <span aria-hidden="true" style={{ fontSize: 30 }}>📱</span>
            <b>{all.length ? "Pick a device" : "No devices yet"}</b>
            <span className="m3-small">{all.length ? "Its owner, who has it, status, photos and history show here." : "Add your first company device with “+ Add device”."}</span>
          </div>
        )}
      </div>
      {viewer && viewerDevice && <PhotoViewer sets={photoSets(viewerDevice.log)} start={viewer} onClose={() => setViewer(null)} />}
    </>
  );
}
