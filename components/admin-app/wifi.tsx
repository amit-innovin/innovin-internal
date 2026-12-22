"use client";
// Admin › Wi-Fi reports (canvas: AdminWifi). Reports carry who sent them (owner decision, Dec 2026):
// acknowledge, mark fixed, or follow up with that person. Each is a held send with Undo, and the
// reporter sees the result on their own report and in the bell. Older reports have no name and
// stay that way. Patterns and Today's checks read the checks people run at the office; a member's
// answer to a follow-up ("Still slow" reopens a Fixed report) shows on the row.
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Wifi } from "lucide-react";
import { Avatar } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useHeldSend } from "@/lib/actions";
import { isSlowCheck } from "@/lib/wifi-checks";
import { useAdminWifiChecks, useWifiReports, type AdminWifiReport, type Patterns } from "@/lib/queries";
import { WIFI_AREAS, WIFI_FIX_NOTE_MAX, WIFI_FOLLOW_UP_MAX, WIFI_MAX_DELAY_MS, WIFI_REPLY_LABEL, WIFI_SLOW_DOWN_MBPS, WIFI_STATUS_LABEL, canMoveWifi } from "@/lib/wifi-rules";
import { useAdminActor } from "./shell";
import { Loading, PageHead, dayLabel, istDay, todayIST } from "./ui";

type Range = "today" | "week";
type Show = "new" | "ack" | "all";
type StatusMove = { ids: string[]; status: "ack" | "fixed"; note: string | null; names: string[] };
type FollowUp = { id: string; text: string; name: string };
const ALL = ["wifi", "all"] as const;
const QUICK = ["Is it still slow?", "We’re on it", "Fixed now, check again?", "Try the desk area for calls"];

const sp = (v: number | null) => (v == null ? "–" : v < 10 ? v.toFixed(1) : String(Math.round(v)));
const first = (name: string | null) => (name ? name.trim().split(/\s+/)[0] : "");
const names = (list: string[]) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?(AM|PM)$/i, (m) => ` ${m.trim().toLowerCase()}`);
const when = (iso: string, today: string) => (istDay(iso) === today ? `Today, ${clock(iso)}` : `${dayLabel(istDay(iso))}, ${clock(iso)}`);
const RANK = { new: 0, ack: 1, fixed: 2 } as const;
const rank = (r: AdminWifiReport) => (r.status ? RANK[r.status] : 3);
const slowTag = (r: AdminWifiReport) => (r.downMbps != null && r.downMbps < WIFI_SLOW_DOWN_MBPS) || (r.delayMs ?? 0) > WIFI_MAX_DELAY_MS;
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function WifiPage() {
  const reports = useWifiReports();
  const actor = useAdminActor();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const range: Range = params.get("range") === "week" ? "week" : "today";
  const show: Show = params.get("show") === "ack" ? "ack" : params.get("show") === "all" ? "all" : "new";
  const areaParam = params.get("area");
  const area = (WIFI_AREAS as readonly string[]).includes(areaParam ?? "") ? areaParam : null;
  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) if (v === null) next.delete(k); else next.set(k, v);
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const [fixing, setFixing] = useState<AdminWifiReport[] | null>(null);
  const [fixNote, setFixNote] = useState("");
  const [following, setFollowing] = useState<AdminWifiReport | null>(null);
  const [fuText, setFuText] = useState("");
  const rowRefs = useRef(new Map<string, HTMLElement>());

  const today = todayIST();
  const weekStart = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const data = useMemo(() => reports.data ?? [], [reports.data]);
  const week = data.filter((r) => istDay(r.createdAt) >= weekStart);
  const todays = week.filter((r) => istDay(r.createdAt) === today);
  const open = data.filter((r) => r.status === "new");
  const acked = data.filter((r) => r.status === "ack");
  const areaCount = new Map<string, number>();
  for (const r of week) if (r.area && r.quality === "poor") areaCount.set(r.area, (areaCount.get(r.area) ?? 0) + 1);
  const hot = [...areaCount.entries()].sort((a, b) => b[1] - a[1])[0];

  // New and Acknowledged are a to-do list, whatever their age; Today / This week only narrow All.
  const rows = (show === "all" ? (range === "today" ? todays : week) : data.filter((r) => r.status === show))
    .filter((r) => !area || r.area === area)
    .sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
  const focusRow = rows.find((r) => r.id === focus) ?? rows[0] ?? null;
  const selectedRows = data.filter((r) => selected.has(r.id) && (r.status === "new" || r.status === "ack"));
  const selectedNew = selectedRows.filter((r) => r.status === "new");

  // The incident: the area with the most New reports, until they're handled.
  const byArea = new Map<string, AdminWifiReport[]>();
  for (const r of open) { const k = r.area ?? "Area not given"; byArea.set(k, [...(byArea.get(k) ?? []), r]); }
  const incident = [...byArea.entries()].sort((a, b) => b[1].length - a[1].length)[0];

  const setStatus = useHeldSend<StatusMove, AdminWifiReport[]>({
    feature: "admin_wifi",
    key: (v) => `wifi:${v.status}:${[...v.ids].sort().join(",")}`,
    queryKey: ALL,
    request: (v) => ({ url: "/api/admin/wifi", method: "PATCH", json: { ids: v.ids, status: v.status, ...(v.note ? { note: v.note } : {}) } }),
    apply: (d, v) => d?.map((r) => {
      if (!v.ids.includes(r.id) || !canMoveWifi(r.status, v.status)) return r;
      const at = new Date().toISOString();
      return v.status === "ack" ? { ...r, status: "ack", ackAt: at, ackBy: actor.name }
        : { ...r, status: "fixed", ackAt: r.ackAt ?? at, ackBy: r.ackBy ?? actor.name, fixedAt: at, fixedBy: actor.name, fixNote: v.note };
    }),
    message: (v) => `${v.status === "ack" ? "Acknowledged" : "Marked fixed"}${v.names.length ? ` · ${names(v.names)} ${v.names.length > 1 ? "see" : "sees"} it` : ""}`,
  });
  const sendFollowUp = useHeldSend<FollowUp, AdminWifiReport[]>({
    feature: "admin_wifi",
    key: (v) => `wifi:fu:${v.id}`,
    queryKey: ALL,
    request: (v) => ({ url: "/api/admin/wifi", method: "PATCH", json: { id: v.id, followUp: v.text } }),
    apply: (d, v) => d?.map((r) => (r.id === v.id ? { ...r, followUp: v.text, followUpAt: new Date().toISOString(), followUpBy: actor.name } : r)),
    message: (v) => `Sending to ${v.name}…`,
    onUndo: (v) => { const r = data.find((x) => x.id === v.id); if (r) { setFuText(v.text); setFollowing(r); } },
  });

  const peopleOf = (list: AdminWifiReport[]) => [...new Set(list.flatMap((r) => (r.name ? [first(r.name)] : [])))];
  const ack = (list: AdminWifiReport[]) => {
    const go = list.filter((r) => canMoveWifi(r.status, "ack"));
    if (!go.length) return;
    setStatus({ ids: go.map((r) => r.id), status: "ack", note: null, names: peopleOf(go) });
    setSelected(new Set());
  };
  const askFix = (list: AdminWifiReport[]) => {
    const go = list.filter((r) => canMoveWifi(r.status, "fixed"));
    if (!go.length) return;
    setFixNote("");
    setFixing(go);
  };
  const fix = () => {
    if (!fixing) return;
    setStatus({ ids: fixing.map((r) => r.id), status: "fixed", note: fixNote.trim() || null, names: peopleOf(fixing) });
    setFixing(null);
    setSelected(new Set());
  };
  const openFollowUp = (r: AdminWifiReport) => {
    if (!r.email) return;
    setFuText(`Hi ${first(r.name)}, thanks for the report${r.area ? ` from the ${r.area.toLowerCase()}` : ""}. Is it still slow for you?`);
    setFollowing(r);
  };
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // j / k move, a acknowledge, m mark fixed, f follow up, x select. Not while typing or in a dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || isTyping(e.target) || fixing || following || document.querySelector(".m3-sheet-wrap")) return;
      if (!rows.length) return;
      const i = Math.max(0, rows.findIndex((r) => r.id === focusRow?.id));
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        const next = rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === "j" ? 1 : -1)))];
        setFocus(next.id);
        rowRefs.current.get(next.id)?.focus();
      } else if (focusRow && e.key === "a") ack([focusRow]);
      else if (focusRow && e.key === "m") askFix([focusRow]);
      else if (focusRow && e.key === "f") openFollowUp(focusRow);
      else if (focusRow && e.key === "x" && canMoveWifi(focusRow.status, "fixed")) toggle(focusRow.id);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const head = <PageHead title="Wi-Fi reports" eyebrow="Admin · Connectivity" sub="Slow speed reports and checks from across the office, with who sent them." />;
  if (!reports.data) return <>{head}<Loading what="Wi-Fi reports" error={reports.error} onRetry={() => reports.refetch()} /></>;

  const chip = (on: boolean, label: string, go: () => void) => <button type="button" className="m3a-chip" aria-pressed={on} onClick={go}>{label}</button>;
  const youOr = (n: string | null) => (!n ? "an admin" : n === actor.name ? "you" : n);
  const at = (iso: string) => (istDay(iso) === today ? `at ${clock(iso)}` : `on ${dayLabel(istDay(iso), { weekday: "short" })}`);
  const trail = (r: AdminWifiReport) => {
    if (r.status === "new" && r.reopenedAt) return `Reopened by ${first(r.name) || "the sender"} ${at(r.reopenedAt)}${r.fixedBy ? ` · was marked fixed by ${youOr(r.fixedBy)}` : ""}`;
    if (r.status === "fixed" && r.fixedAt) return `Marked fixed by ${youOr(r.fixedBy)} ${istDay(r.fixedAt) === today ? `at ${clock(r.fixedAt)}` : `on ${dayLabel(istDay(r.fixedAt), { weekday: "short" })}`}${r.fixNote ? ` · “${r.fixNote}”` : ""}${r.name ? ` · ${first(r.name)} was told` : ""}`;
    if (r.status === "ack" && r.ackAt) return `Acknowledged by ${youOr(r.ackBy)} ${istDay(r.ackAt) === today ? `at ${clock(r.ackAt)}` : `on ${dayLabel(istDay(r.ackAt), { weekday: "short" })}`}`;
    return null;
  };
  const emptyText = `No ${show === "new" ? "new " : show === "ack" ? "acknowledged " : ""}reports${area ? ` from ${area}` : ""}${show === "all" ? (range === "today" ? " today" : " this week") : ""}.`;

  return (
    <div className="awf">
      {head}
      <p className="m3-small awf-keys" aria-hidden="true"><kbd>j</kbd> <kbd>k</kbd> move · <kbd>a</kbd> acknowledge · <kbd>m</kbd> mark fixed · <kbd>f</kbd> follow up · <kbd>x</kbd> select</p>

      <section className="awf-pins" aria-label="Wi-Fi summary">
        <div className="awf-pin"><span className="awf-pin-k" style={{ color: "var(--m3-primary)" }}>Today</span><b className="awf-pin-n">{todays.length}</b><span className="m3-small">Reports today · {open.length} open</span></div>
        <div className="awf-pin"><span className="awf-pin-k" style={{ color: "#65587B" }}>This week</span><b className="awf-pin-n">{week.length}</b><span className="m3-small">Last 7 days</span></div>
        <button type="button" className="awf-pin awf-hot" disabled={!hot} onClick={() => hot && setParams({ area: hot[0], range: "week", show: "all" })}>
          <span className="awf-pin-k">Hotspot</span><b className="awf-hot-name">{hot ? hot[0] : "No hotspot yet"}</b>
          <span className="m3-small">{hot ? `Most reported zone this week · ${hot[1]} ${hot[1] === 1 ? "report" : "reports"} · tap to filter` : "Most reported zone this week"}</span>
        </button>
      </section>

      {incident ? (
        <section className="awf-incident" aria-label="Open now">
          <span className="awf-inc-icon" aria-hidden="true"><Wifi size={19} /></span>
          <span className="awf-inc-text">
            <b>{incident[1].length} new Wi-Fi {incident[1].length === 1 ? "report" : "reports"} · {incident[0]}</b>
            <span className="m3-small">{incident[1].map((r) => `${r.name ?? "Someone"}${r.downMbps != null ? ` ${sp(r.downMbps)} Mbps` : ""}`).join(", ")} · since {clock(incident[1][incident[1].length - 1].createdAt)} · shows on Today until handled</span>
          </span>
          <span className="awf-inc-actions">
            <button type="button" className="m3-btn m3-btn-filled" onClick={() => ack(incident[1])}>Acknowledge{incident[1].length === 2 ? " both" : incident[1].length > 2 ? ` all ${incident[1].length}` : ""}</button>
            <button type="button" className="m3-btn m3-btn-outlined" onClick={() => askFix(incident[1])}>Mark {incident[1].length === 2 ? "both " : incident[1].length > 2 ? `all ${incident[1].length} ` : ""}fixed</button>
          </span>
        </section>
      ) : todays.length > 0 && (
        <section className="awf-incident awf-handled" aria-label="Open now">
          <span className="awf-inc-icon" aria-hidden="true">✓</span>
          <span className="awf-inc-text"><b>Nothing new · the Wi-Fi item on Today is cleared</b><span className="m3-small">Reporters see what you did. New reports bring it back.</span></span>
        </section>
      )}

      <div className="awf-main">
      <section aria-labelledby="awf-reports" className="awf-list-wrap">
        <div className="awf-filters">
          <h2 id="awf-reports" className="m3-title awf-h2">Reports</h2>
          <div role="group" aria-label="Status" className="awf-chips">
            {chip(show === "new", `New ${open.length}`, () => setParams({ show: null }))}
            {chip(show === "ack", `Acknowledged ${acked.length}`, () => setParams({ show: "ack" }))}
            {chip(show === "all", "All", () => setParams({ show: "all" }))}
          </div>
          {show === "all" && (
            <>
              <span className="awf-sep" aria-hidden="true" />
              <div role="group" aria-label="When" className="awf-chips">
                {chip(range === "today", `Today ${todays.length}`, () => setParams({ range: null }))}
                {chip(range === "week", `This week ${week.length}`, () => setParams({ range: "week" }))}
              </div>
            </>
          )}
          {area && <button type="button" className="m3a-chip awf-area" aria-label={`Showing ${area} only. Clear`} onClick={() => setParams({ area: null })}>{area} ✕</button>}
        </div>

        {selectedRows.length > 0 && (
          <div className="awf-bulk" role="region" aria-label="Selected reports">
            <b>{selectedRows.length} selected</b>
            {selectedNew.length > 0 && <button type="button" className="m3-btn awf-bulk-main" onClick={() => ack(selectedNew)}>Acknowledge {selectedNew.length}</button>}
            <button type="button" className="m3-btn awf-bulk-ghost" onClick={() => askFix(selectedRows)}>Mark {selectedRows.length} fixed</button>
            <button type="button" className="m3-btn awf-bulk-clear" onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        )}

        <ul className="m3a-card awf-rows" aria-label="Reports">
          {rows.map((r) => {
            const t = trail(r), on = selected.has(r.id), live = r.status === "new" || r.status === "ack";
            return (
              <li key={r.id} ref={(el) => { if (el) rowRefs.current.set(r.id, el); else rowRefs.current.delete(r.id); }} tabIndex={-1}
                className={`awf-row${focusRow?.id === r.id ? " focus" : ""}${on ? " on" : ""}`} onClick={() => setFocus(r.id)}>
                <span className="awf-row-side">
                  {live && <input type="checkbox" className="awf-check" checked={on} onChange={() => toggle(r.id)} aria-label={`Select ${r.name ?? "report"}, ${when(r.createdAt, today)}`} />}
                  {r.name ? <Avatar name={r.name} pic={r.pic} size={34} /> : <span className="awf-anon" aria-hidden="true">?</span>}
                </span>
                <span className="awf-row-main">
                  <span className="awf-row-top">
                    <b className={r.name ? "" : "awf-noname"}>{r.name ?? "Name not recorded"}</b>
                    <span className="m3-small">{when(r.createdAt, today)}</span>
                    <span className="awf-grow" />
                    {r.downMbps != null && <span className={`m3a-tag ${slowTag(r) ? "awf-tag-slow" : "awf-tag-plain"}`}>{sp(r.downMbps)} / {sp(r.upMbps)} Mbps{r.delayMs ? ` · ${r.delayMs} ms` : ""}</span>}
                    {r.status && <span className={`m3a-tag awf-st-${r.status}`}>{WIFI_STATUS_LABEL[r.status]}</span>}
                  </span>
                  <span className="awf-what">{r.area ?? "Area not given"} <span>· {r.issue ?? (r.quality === "poor" ? "Slow speed" : "Report")}</span></span>
                  <span className={`awf-note${r.note ? "" : " awf-muted"}`}>{r.note || "No note"}</span>
                  {t && <span className="m3-small awf-trail">{t}</span>}
                  {r.followUp && <span className="m3-small awf-trail">{youOr(r.followUpBy) === "you" ? "You" : youOr(r.followUpBy)} followed up: “{r.followUp}”</span>}
                  {r.reply && r.replyAt && (
                    <span className={`awf-reply awf-reply-${r.reply}`}><b>{first(r.name) || "Sender"}: {WIFI_REPLY_LABEL[r.reply]}</b> · {when(r.replyAt, today)}{r.replyNote && <span className="awf-reply-note">“{r.replyNote}”</span>}</span>
                  )}
                  {(live || r.email) && (
                    <span className="awf-row-actions">
                      {r.status === "new" && <button type="button" className="m3-btn m3-btn-filled awf-sm" onClick={(e) => { e.stopPropagation(); ack([r]); }}>Acknowledge</button>}
                      {live && <button type="button" className={`m3-btn awf-sm ${r.status === "ack" ? "m3-btn-filled" : "m3-btn-outlined"}`} onClick={(e) => { e.stopPropagation(); askFix([r]); }}>Mark fixed</button>}
                      {r.email && <button type="button" className="m3-btn m3-btn-outlined awf-sm" onClick={(e) => { e.stopPropagation(); openFollowUp(r); }}>Follow up with {first(r.name)}</button>}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 && <p className="m3a-card awf-empty"><Wifi size={18} aria-hidden="true" />{emptyText}</p>}
      </section>
      <aside className="awf-side" aria-label="Checks">
        <PatternsCard onShow={(a) => setParams({ area: a, range: "week", show: "all" })} />
        <TodaysChecks today={today} onFollowUp={(reportId) => { const r = data.find((x) => x.id === reportId); if (r) openFollowUp(r); }} />
      </aside>
      </div>

      <Sheet open={!!fixing} onClose={() => setFixing(null)} label="Mark fixed">
        <h2 className="m3-title awf-sheet-title">Mark {fixing && fixing.length > 1 ? `${fixing.length} reports` : "it"} fixed</h2>
        {fixing && <p className="m3-small" style={{ margin: 0 }}>{peopleOf(fixing).length ? `${names(peopleOf(fixing))} ${peopleOf(fixing).length > 1 ? "see" : "sees"} it on their report.` : "Older reports have nobody to tell."}</p>}
        <label className="awf-field">
          <span className="m3-small awf-strong">What fixed it? (optional)</span>
          <textarea rows={3} maxLength={WIFI_FIX_NOTE_MAX} value={fixNote} onChange={(e) => setFixNote(e.target.value)} placeholder="Restarted the router by the pantry" />
        </label>
        <div className="awf-sheet-actions">
          <button type="button" className="m3-btn m3-btn-text" onClick={() => setFixing(null)}>Cancel</button>
          <button type="button" className="m3-btn m3-btn-filled" onClick={fix}>Mark fixed</button>
        </div>
      </Sheet>

      <Sheet open={!!following} onClose={() => setFollowing(null)} label={following ? `Follow up with ${following.name}` : "Follow up"}>
        {following && (
          <>
            <div className="awf-fu-head">
              <Avatar name={following.name ?? "?"} pic={following.pic} size={40} />
              <span><b className="awf-fu-title">Follow up with {following.name}</b><span className="m3-small" style={{ display: "block" }}>{following.area ?? "Area not given"} · {when(following.createdAt, today)}{following.downMbps != null ? ` · ${sp(following.downMbps)} Mbps` : ""}</span></span>
            </div>
            <div role="group" aria-label="Quick replies" className="awf-chips">
              {QUICK.map((q) => <button key={q} type="button" className="m3a-chip" aria-pressed={fuText.includes(q)} onClick={() => setFuText(`Hi ${first(following.name)}. ${q}`)}>{q}</button>)}
            </div>
            <label className="awf-field">
              <span className="vh">Message</span>
              <textarea rows={5} maxLength={WIFI_FOLLOW_UP_MAX} value={fuText} onChange={(e) => setFuText(e.target.value)} />
            </label>
            <span className="m3-small">{first(following.name)} sees it on their report and in their notifications. It goes after 5 seconds, so you can undo.</span>
            <div className="awf-sheet-actions">
              <button type="button" className="m3-btn m3-btn-text" onClick={() => setFollowing(null)}>Cancel</button>
              <button type="button" className="m3-btn m3-btn-filled" disabled={!fuText.trim()} onClick={() => {
                sendFollowUp({ id: following.id, text: fuText.trim(), name: first(following.name) });
                setFollowing(null);
              }}>Send to {first(following.name)}</button>
            </div>
          </>
        )}
      </Sheet>
    </div>
  );
}

const hourLabel = (h: number) => { const f = (x: number) => `${x > 12 ? x - 12 : x}${x >= 12 ? " pm" : " am"}`; return `${f(h)}–${f(h + 1)}`; };
const short = (h: number) => String(h > 12 ? h - 12 : h);
const tone = (m: number | null) => (m == null ? "none" : m < WIFI_SLOW_DOWN_MBPS ? "slow" : m < 60 ? "mid" : "fast");

// Patterns (AdminWifi): median download by area and hour over the last 7 days. A number in a cell
// counts slow reports. Pick a cell for its numbers, and show its reports.
function PatternsCard({ onShow }: { onShow: (area: string) => void }) {
  const q = useAdminWifiChecks();
  const [pick, setPick] = useState<[number, number] | null>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const p: Patterns | undefined = q.data?.patterns;
  const empty = !!p && p.cells.every((row) => row.every((c) => c.checks === 0));
  // Start on the slowest cell with reports, so the card opens on what matters.
  const auto = useMemo<[number, number] | null>(() => {
    if (!p) return null;
    let best: [number, number] | null = null, bestV = 0;
    p.cells.forEach((row, a) => row.forEach((c, h) => { if (c.slowReports > bestV) { bestV = c.slowReports; best = [a, h]; } }));
    return best;
  }, [p]);
  const sel = pick ?? auto;
  const move = (e: React.KeyboardEvent, a: number, h: number) => {
    const d = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
    if (!d || !p) return;
    e.preventDefault();
    const na = Math.min(p.areas.length - 1, Math.max(0, a + d[0])), nh = Math.min(p.hours.length - 1, Math.max(0, h + d[1]));
    setPick([na, nh]);
    refs.current.get(`${na}:${nh}`)?.focus();
  };
  const c = p && sel ? p.cells[sel[0]][sel[1]] : null;
  return (
    <section className="m3a-card awf-card" aria-labelledby="awf-patterns">
      <div className="awf-card-head"><h2 id="awf-patterns" className="m3-title awf-h3">Patterns</h2><span className="m3-small">Median download · last 7 days</span></div>
      {q.isError ? (
        <p className="m3-small" role="alert" style={{ margin: 0 }}>Couldn’t load checks. <button type="button" className="awf-link" onClick={() => void q.refetch()}>Retry</button></p>
      ) : !p ? <p className="m3-small" style={{ margin: 0 }}>Loading…</p> : (
        <>
          <div className="awf-grid" role="group" aria-label="Median download by area and hour">
            <span />
            {p.hours.map((h) => <span key={h} className="awf-grid-h" aria-hidden="true">{short(h)}</span>)}
            {p.areas.map((area, a) => (
              <div key={area} className="awf-grid-row">
                <span className="awf-grid-area">{area}</span>
                {p.hours.map((h, hi) => {
                  const cell = p.cells[a][hi], on = !!sel && sel[0] === a && sel[1] === hi;
                  const label = `${area} ${hourLabel(h)}: ${cell.median == null ? "no checks" : `median ${sp(cell.median)} Mbps, ${cell.checks} ${cell.checks === 1 ? "check" : "checks"}`}${cell.slowReports ? `, ${cell.slowReports} slow ${cell.slowReports === 1 ? "report" : "reports"}` : ""}`;
                  return (
                    <button key={h} type="button" ref={(el) => { if (el) refs.current.set(`${a}:${hi}`, el); else refs.current.delete(`${a}:${hi}`); }}
                      className={`awf-cell awf-cell-${empty ? "none" : tone(cell.median)}${on ? " on" : ""}`} aria-label={label} aria-pressed={on} title={label}
                      tabIndex={on || (!sel && a === 0 && hi === 0) ? 0 : -1} onClick={() => setPick([a, hi])} onKeyDown={(e) => move(e, a, hi)}>
                      {!empty && cell.slowReports > 0 ? cell.slowReports : ""}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="awf-legend m3-small">
            {([["fast", "60+ Mbps"], ["mid", "30–60"], ["slow", "Under 30"], ["none", "No checks"]] as const).map(([k, l]) => <span key={k}><i className={`awf-cell-${k}`} />{l}</span>)}
            <span>Number = slow reports</span>
          </div>
          <div className={`awf-cellinfo${c && c.median != null && c.median < WIFI_SLOW_DOWN_MBPS ? " slow" : ""}`} aria-live="polite">
            <span>
              <b>{empty ? "No checks yet this week" : p && sel ? `${p.areas[sel[0]]} · ${hourLabel(p.hours[sel[1]])}` : "Pick a cell"}</b>
              <span className="m3-small" style={{ display: "block" }}>
                {empty ? "Patterns appear once people run checks." : c ? (c.median == null ? "No checks at this time this week."
                  : `Median ${sp(c.median)} Mbps · ${c.checks} ${c.checks === 1 ? "check" : "checks"}, ${c.slowChecks} slow${c.days ? ` · slow on ${c.slowDays} of ${c.days} ${c.days === 1 ? "day" : "days"}` : ""}`) : ""}
              </span>
            </span>
            {!empty && p && sel && c && c.slowReports > 0 && <button type="button" className="m3-btn m3-btn-outlined awf-sm" onClick={() => onShow(p.areas[sel[0]])}>Show reports</button>}
          </div>
        </>
      )}
    </section>
  );
}

// Today's checks, live: who ran one, where, and how it went. Follow up opens the report a slow check filed.
function TodaysChecks({ today, onFollowUp }: { today: string; onFollowUp: (reportId: string) => void }) {
  const q = useAdminWifiChecks();
  const [only, setOnly] = useState<"all" | "slow">("all");
  const all = q.data?.today ?? [];
  const shown = only === "slow" ? all.filter(isSlowCheck) : all;
  return (
    <section className="m3a-card awf-card" aria-labelledby="awf-checks">
      <div className="awf-card-head">
        <h2 id="awf-checks" className="m3-title awf-h3">Today’s checks <span className="awf-live"><i aria-hidden="true" />Live</span></h2>
        <div role="group" aria-label="Which checks" className="awf-chips">
          <button type="button" className="m3a-chip" aria-pressed={only === "all"} onClick={() => setOnly("all")}>All {all.length}</button>
          <button type="button" className="m3a-chip" aria-pressed={only === "slow"} onClick={() => setOnly("slow")}>Slow {all.filter(isSlowCheck).length}</button>
        </div>
      </div>
      {q.isError ? (
        <p className="m3-small" role="alert" style={{ margin: 0 }}>Couldn’t load checks. <button type="button" className="awf-link" onClick={() => void q.refetch()}>Retry</button></p>
      ) : !q.data ? <p className="m3-small" style={{ margin: 0 }}>Loading…</p> : shown.length === 0 ? (
        <p className="m3-small" style={{ margin: 0 }}>{only === "slow" ? "No slow checks today." : "No checks yet today."}</p>
      ) : (
        <ul className="awf-checks" aria-label="Today's checks">
          {shown.map((c) => {
            const slow = isSlowCheck(c);
            return (
              <li key={c.id} className="awf-check-row">
                <Avatar name={c.name} pic={c.pic} size={28} />
                <span className="awf-grow">
                  <b>{c.name}</b> <span className="m3-small">· {when(c.createdAt, today).replace(/^Today, /, "")}</span>
                  <span className="m3-small" style={{ display: "block" }}>{c.area ?? "Area not given"} · {sp(c.downMbps)} / {sp(c.upMbps)} Mbps{c.delayMs != null ? ` · ${c.delayMs} ms` : ""}</span>
                </span>
                <span className={`m3a-tag ${slow ? "awf-tag-slow" : "awf-tag-good"}`}>{slow ? "Slow" : "Good"}{c.reportId ? " · reported" : ""}</span>
                {c.reportId && <button type="button" className="m3-btn m3-btn-outlined awf-sm" onClick={() => onFollowUp(c.reportId!)}>Follow up</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
