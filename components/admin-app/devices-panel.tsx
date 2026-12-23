"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { History, LatestPhotos, photoSets } from "@/components/devices/device-photos";
import { age, dayOnly, DeviceTile, first, logTime, since, STATUS_LABEL, statusNote, Tag, tagOf } from "@/components/devices/device-ui";
import { DEVICE_STATUSES } from "@/lib/devices";
import type { AdminDevice } from "@/lib/queries";
import { useAdminDeviceAction } from "@/lib/queries";

// Admin › Devices detail (board AdminDevices): edit the details in place, who has it, the
// accountable owner, its status, the latest photos and its history. Every change that reaches
// someone (owner, status, check-in, reminders) is held 5 s with Undo by the page.

export type Held =
  | { kind: "owner"; d: AdminDevice; email: string; name: string }
  | { kind: "status"; d: AdminDevice; status: AdminDevice["status"]; note: string }
  | { kind: "checkin"; d: AdminDevice }
  | { kind: "remind"; d: AdminDevice; what: "return" | "accept" };

const FIELDS = [["model", "Model", "Add a model"], ["serial", "Serial or IMEI", "Add a serial"], ["team", "Team", "Add a team"]] as const;
type Field = "name" | "model" | "serial" | "team";

// The details save on their own once you stop typing ("Saving…", then "Saved ✓").
function useAutosave(d: AdminDevice) {
  const act = useAdminDeviceAction();
  const [vals, setVals] = useState<Record<Field, string>>({ name: d.name, model: d.model, serial: d.serial, team: d.team });
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<Partial<Record<Field, string>>>({});
  const flush = () => {
    const patch = pending.current;
    pending.current = {};
    if (!Object.keys(patch).length) return;
    if (patch.name !== undefined && !patch.name.trim()) { setState("error"); setError("A device needs a name"); return; }
    act.mutate({ action: "edit", id: d.id, ...patch }, {
      onSuccess: () => { setState("saved"); setError(null); },
      onError: (e) => { setState("error"); setError(e.message); },
    });
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => { clearTimeout(timer.current); flushRef.current(); }, []);
  const set = (k: Field, v: string) => {
    setVals((x) => ({ ...x, [k]: v }));
    pending.current[k] = v.trim();
    setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  };
  return { vals, set, state, error };
}

function ago(iso: string) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return days < 1 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

export function DevicePanel({ d, people, onClose, hold, onPhoto }: {
  d: AdminDevice; people: { email: string; name: string }[]; onClose: () => void;
  hold: (h: Held) => void; onPhoto: (set: string, photo: string) => void;
}) {
  const save = useAutosave(d);
  const [note, setNote] = useState("");
  const sets = useMemo(() => photoSets(d.log), [d.log]);
  const company = d.kind === "company";
  const late = !!d.holder?.overdue;
  const fixFrom = d.log.find((l) => l.action === "reported" || l.action === "status");
  const owner = d.owner ? people.find((p) => p.email.toLowerCase() === d.owner!.email.toLowerCase())?.name ?? d.owner.name : null;
  const setStatus = (status: AdminDevice["status"]) => {
    const n = note.trim();
    if (status === d.status && !n) return;
    hold({ kind: "status", d, status, note: n });
    setNote("");
  };

  return (
    <aside className="m3a-panel dv-panel" aria-label={d.name}>
      <div className="m3a-panel-body">
        <div className="dv-ph">
          <DeviceTile d={d} size={52} />
          <span className="dv-ph-text">
            <span className="dv-ph-name">
              <input className="dv-ghost" aria-label="Name" maxLength={60} value={save.vals.name} onChange={(e) => save.set("name", e.target.value)} />
              <Tag t={tagOf(d, true)} />
            </span>
            <span className="m3-small">{company ? `Company device · ${[d.team, d.model, d.serial].filter(Boolean).join(" · ")}` : `Personal device · registered by ${d.owner?.name ?? "someone"} on ${dayOnly(d.createdAt)}`}</span>
          </span>
          <span className="dv-saved" data-state={save.state} aria-live="polite">{save.state === "saving" ? "Saving…" : save.state === "saved" ? "Saved ✓" : ""}</span>
          <button type="button" className="cl-icon-btn dv-panel-close" aria-label="Close" onClick={onClose}><X size={18} aria-hidden="true" /></button>
        </div>
        {save.error && <p className="dv-error" role="alert">{save.error}</p>}
        <div className="dv-fields">
          {FIELDS.map(([k, label, ph]) => (
            <label key={k} className="dv-afield"><span className="dv-lbl">{label}</span>
              <input className="m3a-field" maxLength={60} value={save.vals[k]} placeholder={ph} onChange={(e) => save.set(k, e.target.value)} /></label>
          ))}
        </div>

        {company && (
          <div className="dv-two">
            <div className="dv-box" data-late={late ? "" : undefined}>
              <span className="dv-lbl">WHO HAS IT</span>
              <b>{d.holder ? `With ${d.holder.name}` : d.status === "lost" || d.status === "retired" ? STATUS_LABEL[d.status] : "On the shelf"}</b>
              <span className="m3-small dv-box-sub">
                {d.holder ? `Since ${since(d.holder.since)} · ${age(d.holder.since)}${late ? " · over a day" : ""}`
                  : d.status === "lost" || d.status === "retired" ? `Can't be signed out while ${STATUS_LABEL[d.status].toLowerCase()}`
                  : d.lastReturn ? `${d.lastReturn.name} returned it ${dayOnly(d.lastReturn.at)}` : "Never signed out"}
              </span>
              {d.holder && (
                <span className="dv-box-acts">
                  <button type="button" className="m3-btn dv-sm" data-done={d.remindedToday.return ? "" : undefined} disabled={d.remindedToday.return}
                    onClick={() => hold({ kind: "remind", d, what: "return" })}>{d.remindedToday.return ? "Reminded today" : `Remind ${first(d.holder.name)}`}</button>
                  <button type="button" className="m3-btn m3-btn-outlined dv-sm" onClick={() => hold({ kind: "checkin", d })}>Check it in (with {first(d.holder.name)})</button>
                </span>
              )}
            </div>
            <div className="dv-box">
              <label htmlFor={`dv-owner-${d.id}`} className="dv-lbl">OWNER (ACCOUNTABLE)</label>
              <select id={`dv-owner-${d.id}`} className="m3a-field" value={d.owner?.email.toLowerCase() ?? ""} onChange={(e) => {
                const email = e.target.value;
                if (email === (d.owner?.email.toLowerCase() ?? "")) return;
                hold({ kind: "owner", d, email, name: people.find((p) => p.email.toLowerCase() === email)?.name ?? "" });
              }}>
                <option value="">No owner</option>
                {people.map((p) => <option key={p.email} value={p.email.toLowerCase()}>{p.name}</option>)}
              </select>
              <span className="m3-small dv-acc" data-tone={!d.owner ? "none" : d.owner.accepted ? "ok" : "wait"}>
                {!d.owner ? "No one is accountable yet" : d.owner.accepted ? `${first(owner!)} accepted it with 4 photos` : `Waiting for ${first(owner!)} to accept${d.askedAt ? ` · asked ${ago(d.askedAt)}` : ""}`}
              </span>
              {d.owner && !d.owner.accepted && (
                <button type="button" className="m3-btn m3-btn-outlined dv-sm" style={{ alignSelf: "flex-start" }} disabled={d.remindedToday.accept}
                  onClick={() => hold({ kind: "remind", d, what: "accept" })}>{d.remindedToday.accept ? "Reminded" : `Remind ${first(owner!)} to accept`}</button>
              )}
            </div>
          </div>
        )}

        <div className="dv-status">
          <span className="dv-lbl">STATUS</span>
          <div className="dv-status-row">
            {DEVICE_STATUSES.map((s) => <button key={s} type="button" className="dv-st" aria-pressed={d.status === s} onClick={() => setStatus(s)}>{STATUS_LABEL[s]}</button>)}
            <input className="m3a-field dv-st-note" maxLength={200} placeholder="Note (optional)" aria-label="Status note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {(d.status === "damaged" || d.status === "lost") && (
            <div className="dv-fix" data-tone={d.status}>
              <span style={{ flex: 1, minWidth: 0 }}><b>{d.status === "lost" ? "Marked lost" : "Damaged · still usable"}</b>
                {fixFrom && <span className="m3-small" style={{ display: "block" }}>{fixFrom.action === "status" ? statusNote(fixFrom.note) : fixFrom.note}</span>}</span>
              <button type="button" className="m3-btn m3-btn-filled dv-sm" onClick={() => hold({ kind: "status", d, status: "ok", note: d.status === "lost" ? "found" : "repaired" })}>{d.status === "lost" ? "Mark found" : "Mark repaired"}</button>
            </div>
          )}
        </div>

        {sets[0] && (
          <div className="dv-latest-admin">
            <span className="dv-latest-head"><span className="dv-lbl">LATEST CONDITION PHOTOS</span><span className="m3-small">{sets[0].action} · {sets[0].who} · {logTime(sets[0].at)}</span></span>
            <LatestPhotos sets={sets} onOpen={onPhoto} />
          </div>
        )}

        <div className="dv-hist-sec">
          <span className="dv-lbl">HISTORY</span>
          <History log={d.log} admin onOpen={onPhoto} />
        </div>
      </div>
    </aside>
  );
}
