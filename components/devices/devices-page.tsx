"use client";
import { useState } from "react";
import { History, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button, QueryState, StatusChip } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { useDeviceAction, useDevices, type DeviceView } from "@/lib/queries";
import { DeviceActionSheet, DeviceHistorySheet, type DeviceSheetAction } from "./device-photos";

// Devices: company devices with one accountable owner and a sign-out log (shared team devices
// like the QA iPhone), and your own personal devices used for work (BYOD).

const IST = "Asia/Kolkata";
const day = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);
export function since(iso: string) {
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return day(iso) === day(new Date().toISOString()) ? time : `${new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short" }).format(new Date(iso))}, ${time}`;
}
// Placeholder until HR's policy text arrives.
const BYOD_POLICY = "I keep a passcode on this device, keep it updated, and remove company data and accounts when I leave Innovin.";

function CompanyDevice({ d, onAction, onHistory }: { d: DeviceView; onAction: (a: DeviceSheetAction) => void; onHistory: () => void }) {
  return (
    <li className="m3-card m3-stack" style={{ gap: 10 }} aria-label={d.name}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <span className="m3-icon m3-tone-primary" aria-hidden="true"><Smartphone size={20} /></span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <b style={{ fontSize: 16 }}>{d.name}</b>
          <span className="m3-small">{[d.team, d.model].filter(Boolean).join(" · ") || "Company device"}</span>
        </span>
        {d.status !== "ok" && <StatusChip tone="warn">{d.status === "damaged" ? "Damaged" : "Lost"}</StatusChip>}
      </div>
      <span style={{ fontWeight: 600, color: d.holder?.overdue ? "var(--m3-on-warn-container)" : undefined }}>
        {d.holder ? `${d.me.holder ? "With you" : `With ${d.holder.name}`} since ${since(d.holder.since)}${d.holder.overdue ? " · over a day" : ""}` : "Available"}
      </span>
      <span className="m3-small">{d.owner ? `Owner: ${d.me.owner ? "you" : d.owner.name}${d.owner.accepted ? "" : " (hasn't accepted yet)"}` : "No owner yet"}</span>
      {d.note && <span className="m3-small">{d.note}</span>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {d.me.canTake && <Button onClick={() => onAction("take")}>{d.holder ? "Take it over" : "I'm taking it"}</Button>}
        {d.me.canReturn && <Button variant="tonal" onClick={() => onAction("return")}>{d.me.holder ? "Return it" : "Check it in"}</Button>}
        <Button variant="text" onClick={() => onAction("report")}>Report a problem</Button>
        <Button variant="text" aria-label={`History for ${d.name}`} onClick={onHistory}>
          <History size={16} aria-hidden="true" />History{d.log.length > 0 ? ` (${d.log.length})` : ""}
        </Button>
      </div>
    </li>
  );
}

function AcceptCard({ d, onAccept }: { d: DeviceView; onAccept: () => void }) {
  return (
    <section aria-label={`Accept ${d.name}`} className="m3-card m3-stack" style={{ gap: 10, background: "var(--m3-primary-container)", color: "var(--m3-on-primary-container)" }}>
      <b style={{ fontSize: 16 }}>You&apos;re the owner of {d.name}</b>
      <span style={{ fontSize: 14 }}>Accepting makes you accountable for where it is and its condition. Anyone on the team can still sign it out.</span>
      <Button style={{ alignSelf: "flex-start" }} onClick={onAccept}>Accept</Button>
    </section>
  );
}

function PersonalDevices({ list }: { list: { id: string; name: string; model: string }[] }) {
  const act = useDeviceAction();
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [agree, setAgree] = useState(false);
  return (
    <section aria-labelledby="dev-personal" className="td-sec">
      <div className="td-sech"><h2 id="dev-personal">Your personal devices</h2></div>
      <div className="td-card">
        {list.length === 0 && <span className="m3-small">None registered. Add a phone or laptop you use for work.</span>}
        {list.map((p) => (
          <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ flex: 1, minWidth: 0 }}><b>{p.name}</b>{p.model && <span className="m3-small"> · {p.model}</span>}</span>
            <Button variant="text" aria-label={`Remove ${p.name}`} disabled={act.isPending} onClick={() => act.mutate({ action: "remove-personal", id: p.id }, { onError: (e) => toast.error(e.message) })}>Remove</Button>
          </div>
        ))}
        <form className="m3-stack" style={{ gap: 8 }} onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ action: "add-personal", name: name.trim(), model: model.trim(), agree }, { onSuccess: () => { toast.success("Device registered"); setName(""); setModel(""); setAgree(false); }, onError: (err) => toast.error(err.message) });
        }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label style={{ flex: "1 1 160px", display: "flex", flexDirection: "column", gap: 4 }}><span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>Device</span>
              <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="My iPhone" className="m3a-field" style={{ height: 44 }} /></label>
            <label style={{ flex: "1 1 160px", display: "flex", flexDirection: "column", gap: 4 }}><span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>Model (optional)</span>
              <input maxLength={60} value={model} onChange={(e) => setModel(e.target.value)} placeholder="iPhone 13" className="m3a-field" style={{ height: 44 }} /></label>
          </div>
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14 }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18 }} />
            <span>{BYOD_POLICY}</span>
          </label>
          <Button type="submit" variant="outlined" style={{ alignSelf: "flex-start" }} disabled={!name.trim() || !agree || act.isPending}>Add device</Button>
        </form>
      </div>
    </section>
  );
}

export function DevicesPage() {
  const q = useDevices();
  const data = q.data;
  const [sheet, setSheet] = useState<{ id: string; action: DeviceSheetAction } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const activeDevice = sheet ? data?.company.find((d) => d.id === sheet.id) ?? null : null;
  const historyDevice = historyId ? data?.company.find((d) => d.id === historyId) ?? null : null;

  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead eyebrow="Around the office" title="Devices" back="/browse" />
      {!data ? <QueryState error={q.error} onRetry={() => q.refetch()} what="devices" /> : (
        <div className="td-two">
          <div className="m3-stack" style={{ gap: 22, minWidth: 0 }}>
            {data.company.filter((d) => d.me.mustAccept).map((d) => (
              <AcceptCard key={d.id} d={d} onAccept={() => setSheet({ id: d.id, action: "accept" })} />
            ))}
            <section aria-labelledby="dev-company" className="td-sec">
              <div className="td-sech"><h2 id="dev-company">Company devices</h2></div>
              {data.company.length === 0 ? <div className="td-card"><span className="m3-small">No company devices yet.</span></div> : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
                  {data.company.map((d) => (
                    <CompanyDevice
                      key={d.id}
                      d={d}
                      onAction={(action) => setSheet({ id: d.id, action })}
                      onHistory={() => setHistoryId(d.id)}
                    />
                  ))}
                </ul>
              )}
            </section>
          </div>
          <div style={{ minWidth: 0 }}><PersonalDevices list={data.personal} /></div>
        </div>
      )}
      {activeDevice && sheet && (
        <DeviceActionSheet device={activeDevice} action={sheet.action} onClose={() => setSheet(null)} />
      )}
      {historyDevice && (
        <DeviceHistorySheet device={historyDevice} onClose={() => setHistoryId(null)} />
      )}
    </div>
  );
}
