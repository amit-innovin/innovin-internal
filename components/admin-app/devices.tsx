"use client";
import { useState } from "react";
import { Smartphone } from "lucide-react";
import { since } from "@/components/devices/devices-page";
import { Sheet } from "@/components/m3/sheet";
import { useAdminDeviceAction, useAdminDevices, type AdminDevice } from "@/lib/queries";
import { Loading, PageHead, useSnack } from "./ui";

// Admin › Devices: add company devices, name the accountable owner (they accept in the member
// app), see who has each one now, mark damaged/lost/retired, check one back in, read the log.

const STATUS_LABEL: Record<string, string> = { ok: "OK", damaged: "Damaged", lost: "Lost", retired: "Retired" };
const ACTION_LABEL: Record<string, string> = { added: "Added", "owner-set": "Owner changed", "owner-accepted": "Owner accepted", taken: "Took it", returned: "Returned it", reported: "Reported a problem", status: "Status" };

function AddDevice({ people }: { people: { email: string; name: string }[] }) {
  const act = useAdminDeviceAction();
  const snack = useSnack();
  const [f, setF] = useState({ name: "", model: "", serial: "", team: "", ownerEmail: "" });
  const field = (k: keyof typeof f, label: string, placeholder: string) => (
    <div className="m3a-fcol"><label htmlFor={`dv-${k}`} className="m3a-lbl">{label}</label>
      <input id={`dv-${k}`} className="m3a-field" maxLength={60} placeholder={placeholder} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
  );
  return (
    <section aria-labelledby="dv-add-h" className="m3a-half m3a-card">
      <h2 id="dv-add-h" className="m3-title">Add a company device</h2>
      {field("name", "Name", "iPhone 15 – QA")}
      {field("model", "Model (optional)", "iPhone 15, 128 GB")}
      {field("serial", "Serial or IMEI (optional)", "F2LXXXXXXX")}
      {field("team", "Team (optional)", "QA")}
      <div className="m3a-fcol"><label htmlFor="dv-owner" className="m3a-lbl">Owner (accountable)</label>
        <select id="dv-owner" className="m3a-field" value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })}>
          <option value="">Choose later</option>
          {people.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
        </select></div>
      <div><button type="button" className="m3-btn m3-btn-filled" disabled={!f.name.trim() || act.isPending}
        onClick={() => act.mutate({ action: "add", ...f }, { onSuccess: () => { snack(`${f.name.trim()} added${f.ownerEmail ? "; the owner accepts it in the app" : ""}`); setF({ name: "", model: "", serial: "", team: "", ownerEmail: "" }); }, onError: (e) => snack(e.message) })}>Add device</button></div>
    </section>
  );
}

function Manage({ d, people, onClose }: { d: AdminDevice; people: { email: string; name: string }[]; onClose: () => void }) {
  const act = useAdminDeviceAction();
  const snack = useSnack();
  const [owner, setOwner] = useState(d.owner?.email ?? "");
  const [status, setStatus] = useState(d.status);
  const [note, setNote] = useState("");
  const run = (input: Record<string, unknown>, done: string) => act.mutate({ id: d.id, ...input }, { onSuccess: () => snack(done), onError: (e) => snack(e.message) });
  return (
    <Sheet open onClose={onClose} label={d.name}>
      <h2 className="m3-title">{d.name}</h2>
      <span className="m3-small">{[d.team, d.model, d.serial].filter(Boolean).join(" · ")}</span>
      {d.kind === "company" && (
        <>
          <div className="m3a-fcol"><label htmlFor="mg-owner" className="m3a-lbl">Owner</label>
            <div style={{ display: "flex", gap: 8 }}>
              <select id="mg-owner" className="m3a-field" value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">No owner</option>
                {people.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
              </select>
              <button type="button" className="m3-btn m3-btn-tonal" disabled={act.isPending || owner === (d.owner?.email ?? "")} onClick={() => run({ action: "set-owner", ownerEmail: owner }, owner ? "Owner set; they accept it in the app" : "Owner removed")}>Save</button>
            </div></div>
          {d.holder && <button type="button" className="m3-btn m3-btn-outlined" style={{ alignSelf: "flex-start" }} disabled={act.isPending} onClick={() => run({ action: "return", note: "Checked in by an admin" }, `${d.name} checked in`)}>Check it in (with {d.holder.name})</button>}
        </>
      )}
      <div className="m3a-fcol"><label htmlFor="mg-status" className="m3a-lbl">Status</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select id="mg-status" className="m3a-field" style={{ flex: "1 1 120px" }} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <input aria-label="Status note" className="m3a-field" style={{ flex: "2 1 160px" }} maxLength={200} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="m3-btn m3-btn-tonal" disabled={act.isPending || (status === d.status && !note.trim())} onClick={() => run({ action: "status", status, note: note.trim() }, "Status saved")}>Save</button>
        </div></div>
      <h3 className="m3-title" style={{ fontSize: 16, marginTop: 4 }}>History</h3>
      <ol aria-label="History" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        {d.log.map((l) => (
          <li key={l.id} className="m3-small" style={{ color: "var(--m3-on-surface)" }}>
            <b>{since(l.at)}</b> · {l.name} · {ACTION_LABEL[l.action] ?? l.action}{l.note ? ` · ${l.note}` : ""}
          </li>
        ))}
      </ol>
    </Sheet>
  );
}

function Row({ d, onManage }: { d: AdminDevice; onManage: () => void }) {
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 14, minHeight: 64, padding: "10px 20px", boxSizing: "border-box", flexWrap: "wrap" }}>
      <span className="m3-icon m3-tone-primary" aria-hidden="true"><Smartphone size={18} /></span>
      <div style={{ flex: "1 1 200px", minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{d.name}{d.status !== "ok" && <span className="m3a-tag" style={{ marginLeft: 8, height: 20, padding: "0 7px", fontSize: 11, background: "#FFF3CC", color: "#5C4300" }}>{STATUS_LABEL[d.status]}</span>}</div>
        <div className="m3-small">
          {d.kind === "personal" ? `Personal · ${d.owner?.name ?? ""}`
            : `${d.holder ? `With ${d.holder.name} since ${since(d.holder.since)}${d.holder.overdue ? " · over a day" : ""}` : "Available"} · ${d.owner ? `Owner ${d.owner.name}${d.owner.accepted ? "" : " (not accepted)"}` : "No owner"}`}
        </div>
      </div>
      <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Manage ${d.name}`} onClick={onManage}>Manage</button>
    </li>
  );
}

export function DevicesAdmin() {
  const q = useAdminDevices();
  const [open, setOpen] = useState<string | null>(null);
  const head = <PageHead title="Devices" eyebrow="Admin · Office" />;
  if (!q.data) return <>{head}<Loading what="devices" error={q.error} onRetry={() => q.refetch()} /></>;
  const { devices, people } = q.data;
  const company = devices.filter((d) => d.kind === "company");
  const personal = devices.filter((d) => d.kind === "personal");
  const current = devices.find((d) => d.id === open);
  return (
    <>
      {head}
      <div className="m3a-cols">
        <AddDevice people={people} />
        <section aria-labelledby="dv-list-h" className="m3a-half m3a-card m3a-flush" style={{ gap: 0 }}>
          <h2 id="dv-list-h" className="m3-title" style={{ padding: "16px 20px 8px" }}>Company devices</h2>
          {company.length === 0 ? <p className="m3-body" style={{ margin: 0, padding: "8px 20px 20px" }}>No company devices yet.</p> : (
            <ul className="m3a-list m3a-topline">{company.map((d) => <Row key={d.id} d={d} onManage={() => setOpen(d.id)} />)}</ul>
          )}
          <h2 className="m3-title" style={{ padding: "16px 20px 8px" }}>Personal devices (BYOD)</h2>
          {personal.length === 0 ? <p className="m3-body" style={{ margin: 0, padding: "8px 20px 20px" }}>Nobody has registered one yet.</p> : (
            <ul className="m3a-list m3a-topline">{personal.map((d) => <Row key={d.id} d={d} onManage={() => setOpen(d.id)} />)}</ul>
          )}
        </section>
      </div>
      {current && <Manage key={current.id} d={current} people={people} onClose={() => setOpen(null)} />}
    </>
  );
}
