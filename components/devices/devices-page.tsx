"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { QueryState } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { Sheet } from "@/components/m3/sheet";
import { isTyping, useWide } from "@/components/admin-app/inbox";
import { inShow, matches, overdueFirst, type DeviceShow, type DeviceView } from "@/lib/devices";
import { useDeviceAction, useDevices } from "@/lib/queries";
import { History, LatestPhotos, PhotoFlow, photoSets, PhotoViewer, type DeviceSheetAction } from "./device-photos";
import { DeviceTile, dayOnly, iconOf, since, Tag, tagOf, whereLine } from "./device-ui";

// Devices (boards DevicesPhone/DevicesDesktop): company devices with one accountable owner and a
// sign-out log (shared team devices like the QA iPhone), and your own personal devices used for
// work (BYOD). Phones: a list, and a sheet for the picked device. Desktop: the list on the left,
// the picked device on the right. The filter and the open device live in the address.

const SHOWS: [DeviceShow, string][] = [["all", "All"], ["free", "Available"], ["out", "With someone"], ["mine", "Mine"]];
// Placeholder until HR's policy text arrives.
const BYOD_POLICY = "I keep a passcode on this device, keep it updated, and remove company data and accounts when I leave Innovin.";

// What you can do with it, first one first (the desktop row's quick action uses it).
function actionsFor(d: DeviceView): [DeviceSheetAction, string][] {
  const main: [DeviceSheetAction, string][] = d.me.holder ? [["return", "Return it"]] : d.me.canTake ? [["take", d.holder ? "Take it over" : "I'm taking it"]] : [];
  return d.kind === "company" ? [...main, ["report", "Report a problem"]] : main;
}

function Detail({ d, onAction, onPhoto }: { d: DeviceView; onAction: (a: DeviceSheetAction) => void; onPhoto: (set: string, photo: string) => void }) {
  const where = d.holder ? `${d.me.holder ? "With you" : `With ${d.holder.name}`}${d.holder.overdue ? " · over a day" : ""}` : d.status === "lost" || d.status === "retired" ? whereLine(d).text : "On the shelf";
  const sets = useMemo(() => photoSets(d.log), [d.log]);
  return (
    <article className="dv-detail" aria-label={d.name}>
      <div className="dv-detail-head">
        <DeviceTile d={d} size={52} />
        <span style={{ flex: 1, minWidth: 0 }}><b className="dv-detail-name">{d.name}</b><span className="m3-small" style={{ display: "block" }}>{[d.team, d.model].filter(Boolean).join(" · ")}</span></span>
        <Tag t={tagOf(d)} />
      </div>
      <div className="dv-facts">
        <span><span>Where it is</span><b data-late={d.holder?.overdue ? "" : undefined}>{where}</b></span>
        <span><span>Owner</span><b>{d.owner ? `${d.me.owner ? "You" : d.owner.name}${d.owner.accepted ? "" : " (not accepted yet)"}` : "No owner yet"}</b></span>
      </div>
      <div className="dv-acts">
        {d.me.mustAccept && <button type="button" className="m3-btn m3-btn-filled" onClick={() => onAction("accept")}>Accept with photos</button>}
        {actionsFor(d).map(([a, label]) => (
          <button key={a} type="button" className={`m3-btn ${a === "report" ? "m3-btn-outlined dv-report" : "m3-btn-filled"}`} onClick={() => onAction(a)}>{label}</button>
        ))}
      </div>
      <LatestPhotos sets={sets} onOpen={onPhoto} label={(s) => `Last condition photos · ${since(s.at)}, by ${s.who}`} />
      <section aria-label="History" className="dv-hist-sec">
        <b className="dv-sub">History</b>
        <History log={d.log} onOpen={onPhoto} />
      </section>
    </article>
  );
}

function AddPersonal({ onClose }: { onClose: () => void }) {
  const act = useDeviceAction();
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [agree, setAgree] = useState(false);
  return (
    <Sheet open onClose={onClose} label="Add a personal device">
      <form className="dv-flow" onSubmit={(e) => {
        e.preventDefault();
        act.mutate({ action: "add-personal", name: name.trim(), model: model.trim(), agree }, { onSuccess: () => { toast("Device registered"); onClose(); }, onError: (err) => toast.error(err.message) });
      }}>
        <b className="dv-flow-title">Add a phone or laptop you use for work</b>
        <label className="dv-field"><span className="m3-small dv-label">Device</span><input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="My iPhone" /></label>
        <label className="dv-field"><span className="m3-small dv-label">Model (optional)</span><input maxLength={60} value={model} onChange={(e) => setModel(e.target.value)} placeholder="iPhone 15" /></label>
        <label className="dv-agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>{BYOD_POLICY}</span></label>
        <div className="dv-flow-foot">
          <button type="button" className="m3-btn m3-btn-text" onClick={onClose}>Cancel</button>
          <button type="submit" className="m3-btn m3-btn-filled" disabled={!name.trim() || !agree || act.isPending}>Add device</button>
        </div>
      </form>
    </Sheet>
  );
}

function Personal({ list }: { list: { id: string; name: string; model: string; createdAt: string }[] }) {
  const act = useDeviceAction();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const remove = (p: { id: string; name: string }) => {
    clearTimeout(timer.current);
    if (removing !== p.id) { setRemoving(p.id); timer.current = setTimeout(() => setRemoving(null), 3000); return; }
    setRemoving(null);
    act.mutate({ action: "remove-personal", id: p.id }, { onSuccess: () => toast(`${p.name} removed. Remove company data and accounts from it too.`), onError: (e) => toast.error(e.message) });
  };
  return (
    <section className="dv-personal" aria-labelledby="dv-personal-h">
      <h2 id="dv-personal-h" className="dv-h2">Your personal devices</h2>
      <div className="dv-card">
        {list.length === 0 && <span className="m3-small dv-none-line">None registered yet.</span>}
        {list.map((p) => (
          <div key={p.id} className="dv-prow">
            <DeviceTile d={{ ...p, kind: "personal" }} size={36} />
            <span style={{ flex: 1, minWidth: 0 }}><b>{p.name}</b><span className="m3-small" style={{ display: "block" }}>{[p.model, `policy accepted ${dayOnly(p.createdAt)}`].filter(Boolean).join(" · ")}</span></span>
            <button type="button" className="m3-btn dv-remove" data-armed={removing === p.id ? "" : undefined} aria-label={removing === p.id ? `Tap again to remove ${p.name}` : `Remove ${p.name}`} disabled={act.isPending} onClick={() => remove(p)}>
              {removing === p.id ? "Tap again to remove" : "Remove"}
            </button>
          </div>
        ))}
        <button type="button" className="m3-btn dv-add" onClick={() => setAdding(true)}>+ Add a phone or laptop you use for work</button>
      </div>
      {adding && <AddPersonal onClose={() => setAdding(false)} />}
    </section>
  );
}

export function DevicesPage() {
  const q = useDevices();
  const params = useSearchParams();
  const router = useRouter();
  const wide = useWide();
  const [search, setSearch] = useState("");
  const [flow, setFlow] = useState<{ id: string; action: DeviceSheetAction } | null>(null);
  const [viewer, setViewer] = useState<{ id: string; set: string; photo: string } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const show = SHOWS.find(([k]) => k === params.get("show"))?.[0] ?? "all";
  const asked = params.get("device");
  const data = q.data;

  // From the live address, so a late callback never brings back an old filter.
  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    router.replace(`/devices${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const company = useMemo(() => data?.company ?? [], [data]);
  const list = useMemo(() => overdueFirst(company.filter((d) => inShow(d, show) && matches(d, search))), [company, show, search]);
  const mine = company.filter((d) => d.me.holder);
  const toAccept = company.filter((d) => d.me.mustAccept);
  const selected = wide ? list.find((d) => d.id === asked) ?? list[0] ?? null : company.find((d) => d.id === asked) ?? null;
  const flowDevice = flow ? company.find((d) => d.id === flow.id) ?? null : null;
  const viewerDevice = viewer ? company.find((d) => d.id === viewer.id) ?? null : null;

  // A link to a device that isn't listed (retired, or removed): show the list, drop the link.
  const stale = !!asked && !!data && !company.some((d) => d.id === asked);
  useEffect(() => { if (stale) setParams({ device: null }); }, [stale]);

  // "/" finds a device (desktop), unless you're typing or a sheet is open.
  useEffect(() => {
    if (!wide) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target) || document.querySelector(".m3-sheet-wrap, .dv-viewer")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [wide]);

  // Starting an action from a phone's device sheet swaps the sheet for the photo flow.
  const start = (d: DeviceView, action: DeviceSheetAction) => { if (!wide && asked) setParams({ device: null }); setFlow({ id: d.id, action }); };
  const openPhoto = (d: DeviceView) => (set: string, photo: string) => setViewer({ id: d.id, set, photo });

  return (
    <div className="m3 m3-page m3-today dv-page">
      <PageHead eyebrow="Around the office" title="Devices" back="/browse" />
      {!data ? <QueryState error={q.error} onRetry={() => q.refetch()} what="devices" /> : (
        <>
          <div className="dv-top">
            {toAccept.map((d) => (
              <section key={d.id} className="dv-accept" aria-label={`Accept ${d.name}`}>
                <span className="dv-wide-only dv-accept-icon" aria-hidden="true">{iconOf(d).icon}</span>
                <span className="dv-accept-text">
                  <b>You&apos;re the owner of {d.name}</b>
                  <span>Accepting makes you accountable for where it is and its condition. Anyone on the team can still sign it out. It takes 4 photos.</span>
                </span>
                <button type="button" className="m3-btn m3-btn-filled" onClick={() => start(d, "accept")}>Accept with photos</button>
              </section>
            ))}
            <section className="dv-holding" aria-label="What you're holding">
              <span className="dv-holding-icon" aria-hidden="true">{mine.length ? "🤲" : "✅"}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{mine.length ? `You're holding ${mine.map((d) => d.name).join(", ")}` : "You're not holding any company device"}</b>
                <span className="m3-small" style={{ display: "block" }}>{mine.length ? `Since ${since(mine[0].holder!.since)} · return it when you're done` : "Take one from the list when you need it"}</span>
              </span>
              {mine.length > 0 && <button type="button" className="m3-btn m3-btn-tonal dv-wide-only" onClick={() => start(mine[0], "return")}>Return it</button>}
            </section>
          </div>

          <div className="dv-layout">
            <div className="dv-left">
              <div className="dv-tools">
                <label className="dv-search">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#41474D" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                  <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search devices or people" aria-label="Search devices or people" />
                  <kbd className="dv-wide-only" aria-hidden="true">/</kbd>
                </label>
                <div className="dv-chips" role="group" aria-label="Show">
                  {SHOWS.map(([k, label]) => <button key={k} type="button" className="cl-chip" aria-pressed={show === k} onClick={() => setParams({ show: k === "all" ? null : k })}>{label}</button>)}
                </div>
              </div>

              {company.length === 0 ? <p className="dv-none">No company devices yet.</p> : (
                <div className="dv-list" role="list" aria-label="Company devices">
                  {wide && <div className="dv-drow dv-dhead" aria-hidden="true"><span /><span>Device</span><span>Team</span><span>Where it is</span><span /><span /></div>}
                  {list.length === 0 && <p className="dv-none-in">No devices match.</p>}
                  {list.map((d) => {
                    const w = whereLine(d, { team: !wide });
                    const quick = actionsFor(d)[0];
                    return wide ? (
                      <div key={d.id} role="listitem" className="dv-drow" aria-current={selected?.id === d.id ? "true" : undefined}>
                        <button type="button" className="dv-drow-open" aria-label={d.name} onClick={() => setParams({ device: d.id })} />
                        <DeviceTile d={d} size={40} />
                        <span className="dv-cell"><b>{d.name}</b><span className="m3-small" style={{ display: "block" }}>{d.model}</span></span>
                        <span className="dv-cell m3-small">{d.team}</span>
                        <span className="dv-cell dv-where" data-tone={w.tone}>{w.text}</span>
                        <span className="dv-cell dv-end">
                          <Tag t={tagOf(d)} />
                          {quick && quick[0] !== "report" && <button type="button" className="m3-btn dv-quick" onClick={() => start(d, quick[0])}>{quick[1]}</button>}
                        </span>
                        <span className="dv-chev" aria-hidden="true">›</span>
                      </div>
                    ) : (
                      <div key={d.id} role="listitem" className="dv-li">
                        <button type="button" className="dv-row" aria-label={d.name} onClick={() => setParams({ device: d.id })}>
                          <DeviceTile d={d} />
                          <span style={{ flex: 1, minWidth: 0 }}><b>{d.name}</b><span className="dv-where" data-tone={w.tone}>{w.text}</span></span>
                          <Tag t={tagOf(d)} />
                          <span className="dv-chev" aria-hidden="true">›</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <Personal list={data.personal} />
            </div>
            {wide && selected && (
              <aside className="dv-right">
                <Detail key={selected.id} d={selected} onAction={(a) => start(selected, a)} onPhoto={openPhoto(selected)} />
              </aside>
            )}
          </div>
        </>
      )}
      {!wide && selected && !flow && (
        <Sheet open onClose={() => setParams({ device: null })} label={selected.name}>
          <Detail d={selected} onAction={(a) => start(selected, a)} onPhoto={openPhoto(selected)} />
        </Sheet>
      )}
      {flow && flowDevice && <PhotoFlow key={`${flow.id}-${flow.action}`} device={flowDevice} action={flow.action} onClose={() => setFlow(null)} />}
      {viewer && viewerDevice && <PhotoViewer sets={photoSets(viewerDevice.log)} start={viewer} onClose={() => setViewer(null)} />}
    </div>
  );
}
