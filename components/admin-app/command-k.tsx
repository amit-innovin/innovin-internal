"use client";
// Admin ⌘K palette (board: AdminCommandK): jump to a person, claim, device, event, announcement,
// page or setting, or do one of Needs you's actions. Mounted only while open, so its data loads
// the first time it opens. Everything comes from admin queries the app already has.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useHeldSend } from "@/lib/actions";
import { ampm } from "@/lib/office";
import { flatten, moveIndex, PALETTE_KINDS, paletteGroups, pushRecent, splitMatch, type PaletteItem, type PaletteScope } from "@/lib/palette";
import { useAdminClaims, useAdminDevices, useAdminEvents, useAdminOverview, useAnnouncements, useClosedDays, useDirectory, useSnacks, useSnackTimes } from "@/lib/queries";
import { ALSO, message, pageCards, request, type Op } from "./needs-you";
import { useExtendOrder } from "./office-times";
import { dayLabel, timeAMPM, todayIST } from "./ui";

const RECENT_KEY = "inhouse.admin.palette.recent";
// Actions sent from the palette this session, so a reopened palette doesn't offer them again
// before the server catches up. Undo or a failed send puts them back.
const done = new Set<string>();

const readRecent = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 5) : []; } catch { return []; }
};
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const TINTS = ["#CAE6FF", "#CDEBD6", "#EBDCFF", "#FFDDB0", "#FFD9E2"];
const tintOf = (email: string) => TINTS[[...email].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
const daysAgo = (iso: string) => {
  const d = Math.floor((Date.parse(`${todayIST()}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};
// The cut-off 30 minutes on, as the server moves it (never past 11:59 pm).
const plus30 = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); const n = Math.min(23 * 60 + 59, h * 60 + m + 30); return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; };
const KIND_TINT: Record<string, string> = { claims: "#CDEBD6", devices: "#D3E5F5", events: "#EBDCFF", ann: "#FFD9E2", pages: "#EBEEF4", settings: "#FFF1C2", actions: "#EBEEF4" };

type Run = { href?: string; external?: boolean; act?: () => void };

export function CommandK({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const overview = useAdminOverview();
  const directory = useDirectory();
  const claims = useAdminClaims();
  const devices = useAdminDevices();
  const events = useAdminEvents("upcoming");
  const announcements = useAnnouncements();
  const snacks = useSnacks();
  const times = useSnackTimes();
  const closed = useClosedDays();
  const extend = useExtendOrder();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<PaletteScope>("all");
  const [at, setAt] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [, bump] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRecent(readRecent());
    const back = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => back?.focus?.();
  }, []);

  const held = useHeldSend<Op>({
    feature: "admin_palette",
    key: (o) => `today:${o.card}`,
    request,
    message,
    onSent: (o) => { for (const queryKey of [["admin", "overview"], ...(ALSO[o.op] ?? [])]) void qc.invalidateQueries({ queryKey }); },
    onUndo: (o) => { done.delete(o.card); bump((n) => n + 1); },
    onFailed: (o) => { done.delete(o.card); bump((n) => n + 1); },
  });

  const { items, runs, suggested } = useMemo(() => {
    const items: PaletteItem[] = [], runs = new Map<string, Run>(), suggested: string[] = [];
    const add = (i: PaletteItem, r: Run) => { items.push(i); runs.set(i.id, r); };
    const people = (overview.data?.people ?? []).filter((p) => !p.left);
    const teams = new Map((directory.data?.people ?? []).map((p) => [p.email.toLowerCase(), p.team]));
    const holding = new Map((devices.data?.devices ?? []).filter((d) => d.holder).map((d) => [d.holder!.email.toLowerCase(), d.name]));

    // Actions (Needs you's), suggested in this order when nothing is typed.
    const needs = overview.data?.needsYou ?? [];
    for (const c of needs) {
      if (c.act?.type === "leave" && !done.has(c.id)) {
        const a = c.act;
        add({ id: `a-leave:${a.id}`, kind: "actions", title: `Approve ${a.first}’s leave`, sub: c.title.replace(/^[^·]+· /, "") + (c.sub ? ` · ${c.sub}` : ""), icon: "✓", tag: "Sends", keywords: "leave approve" },
          { act: () => { done.add(c.id); held({ op: "leave", card: c.id, id: a.id, approve: true, note: "", first: a.first }); } });
        add({ id: `a-leave-r:${a.id}`, kind: "actions", title: `Reject ${a.first}’s leave…`, sub: "Asks for a reason first", icon: "✕", tag: "Sends", keywords: "leave reject decline" },
          { href: `/admin/review?q=leave&from=today&id=${encodeURIComponent(a.id)}` });
        suggested.push(`a-leave:${a.id}`);
      }
    }
    const waiting = people.filter((p) => p.today === null && !p.checkinNudged);
    if (waiting.length && !done.has("nudge:all")) {
      const names = waiting.slice(0, 3).map((p) => p.name.split(/\s+/)[0]).join(", ");
      add({ id: "a-nudge", kind: "actions", title: "Nudge people who haven’t marked attendance", sub: `${names}${waiting.length > 3 ? " and others" : ""} · ${waiting.length} ${waiting.length === 1 ? "person" : "people"}`, icon: "👋", tag: "Sends", keywords: "nudge remind attendance mark not marked" },
        { act: () => { done.add("nudge:all"); held({ op: "nudge", card: "nudge:all", n: waiting.length }); } });
      suggested.push("a-nudge");
    }
    for (const c of needs) {
      if (c.act?.type === "fix" && !done.has(c.id)) {
        const a = c.act;
        add({ id: `a-fix:${a.id}`, kind: "actions", title: `Approve ${a.first}’s fix`, sub: c.sub || c.title, icon: "🕘", tag: "Sends", keywords: "fix attendance approve" },
          { act: () => { done.add(c.id); held({ op: "fix", card: c.id, id: a.id, approve: true, note: "", first: a.first }); } });
        suggested.push(`a-fix:${a.id}`);
      }
    }
    for (const c of pageCards(snacks.data, devices.data)) {
      const d = c.local?.device;
      if (d && !d.reminded && !done.has(c.id)) {
        const name = devices.data?.devices.find((x) => x.id === d.id)?.name ?? "the device";
        add({ id: `a-remind:${d.id}`, kind: "actions", title: `Remind ${d.first} to return ${name}`, sub: c.sub, icon: "📱", tag: "Sends", keywords: "device remind return" },
          { act: () => { done.add(c.id); held({ op: "remind", card: c.id, id: d.id, first: d.first }); } });
        suggested.push(`a-remind:${d.id}`);
      }
    }
    const today = snacks.data?.today;
    if (today && !today.ordered && snacks.data!.shelf.some((x) => !x.offToday)) {
      add({ id: "a-extend", kind: "actions", title: "Extend today’s snack order by 30 min", sub: `Order time ${ampm(today.orderAt)} → ${ampm(plus30(today.orderAt))}`, icon: "🥟", tag: "Undo", keywords: "snack order extend time cutoff" },
        { act: () => void extend({ minutes: 30, label: "Order time extended · members see the new time", before: today.extendedBy > 0 ? today.orderAt : null }) });
      suggested.push("a-extend");
    }
    add({ id: "a-audit", kind: "actions", title: "Open the audit log", sub: "Who changed what: roles, leave, claims, devices, Speak up status, Office…", icon: "🗂️", keywords: "audit log history changes who" }, { href: "/admin/audit" });
    suggested.push("a-audit");

    // People, and "Changes about …" for each.
    for (const p of people) {
      const email = p.email.toLowerCase();
      const state = p.today === "office" ? "in the office today" : p.today === "remote" ? "remote today" : p.today === "leave" ? "on leave today" : "not in yet";
      const extra = p.pendingLeaveCount > 0 ? "leave request waiting" : holding.has(email) ? `has ${holding.get(email)}` : p.monthTarget ? `${p.monthOfficeDays} of ${p.monthTarget} office days` : "";
      const sub = [teams.get(email), state, extra].filter(Boolean).join(" · ");
      add({ id: `p:${email}`, kind: "people", title: p.name, sub, initials: initials(p.name), tint: tintOf(email), keywords: email.split("@")[0] }, { href: `/admin/people?person=${encodeURIComponent(email)}` });
      add({ id: `a-log:${email}`, kind: "actions", title: `Changes about ${p.name}`, sub: "Audit log filtered to them", icon: "🗂️", keywords: "audit history changes" }, { href: `/admin/audit?about=${encodeURIComponent(email)}&when=all` });
    }

    for (const c of claims.data ?? []) {
      const status = c.status === "submitted" ? `Submitted ${daysAgo(c.createdAt)}` : c.status === "approved" ? "Approved · to pay" : c.status === "paid" ? "Paid" : "Rejected";
      add({ id: `c:${c.id}`, kind: "claims", title: `${c.name} · ${rupees(c.amountPaise)} · ${c.purpose || c.category}`, sub: `${status} · ${c.files.length} ${c.files.length === 1 ? "bill" : "bills"}`, icon: "🧾", keywords: `claim ${c.category}` }, { href: `/admin/claims?claim=${encodeURIComponent(c.id)}` });
    }
    for (const d of devices.data?.devices ?? []) {
      const sub = d.holder ? `With ${d.holder.name} since ${dayLabel(d.holder.since.slice(0, 10))} ${timeAMPM(d.holder.since)}${d.holder.overdue ? " · over a day" : ""}`
        : d.status === "lost" || d.status === "retired" ? (d.status === "lost" ? "Lost" : "Retired")
          : d.owner ? `Owner ${d.owner.name}${d.owner.accepted ? "" : " (not accepted)"}` : "On the shelf";
      add({ id: `d:${d.id}`, kind: "devices", title: d.name, sub, icon: /mac|laptop|book/i.test(`${d.name} ${d.model}`) ? "💻" : "📱", keywords: `device ${d.model} ${d.team}` }, { href: `/admin/devices?device=${encodeURIComponent(d.id)}` });
    }
    for (const e of events.data ?? []) {
      if (e.cancelledAt) continue;
      add({ id: `e:${e.id}`, kind: "events", title: e.title, sub: `${dayLabel(e.startsAt.slice(0, 10))}, ${timeAMPM(e.startsAt)}${e.location ? ` · ${e.location}` : ""} · ${e.going} going`, icon: "📅", keywords: `event ${e.category}` }, { href: `/admin/publish?tab=events&open=${encodeURIComponent(e.id)}` });
    }
    for (const a of announcements.data ?? []) {
      add({ id: `n:${a.id}`, kind: "ann", title: a.title, sub: a.important ? `Important · seen by ${a.seen ?? 0} · posted ${dayLabel(a.createdAt.slice(0, 10))}` : `Feed post · posted ${dayLabel(a.createdAt.slice(0, 10))}`, icon: "📣", keywords: "announcement" }, { href: `/admin/publish?open=${encodeURIComponent(a.id)}` });
    }

    const PAGES: [string, string, string, string, string][] = [
      ["today", "Today", "Admin home", "🏠", "/admin"], ["people", "People", "Month grid, leave, roles, exempt, left", "👥", "/admin/people"],
      ["speak", "Speak up", "Anonymous messages, reported posts, Feedback", "💬", "/admin/speak-up"], ["publish", "Publish", "Announcements and events", "📣", "/admin/publish"],
      ["office", "Office", "Closed days, tea and snack times, snack shelf", "🏢", "/admin/office"], ["wifi", "Wi-Fi reports", "Reports and speed checks", "📶", "/admin/wifi"],
      ["claims", "Claims", "Reimbursements to review and pay", "🧾", "/admin/claims"], ["devices", "Devices", "Company devices, owners, who has them", "📱", "/admin/devices"],
      ["audit", "Audit log", "Who changed what", "🗂️", "/admin/audit"],
    ];
    for (const [id, title, sub, icon, href] of PAGES) add({ id: `g:${id}`, kind: "pages", title, sub, icon, keywords: "page" }, { href });
    add({ id: "g:member", kind: "pages", title: "Member app", sub: "Open the app everyone uses", icon: "↗", keywords: "page member app" }, { href: "/", external: true });

    const t = times.data?.saved;
    const next = (closed.data ?? []).filter((d) => d.date >= todayIST()).sort((a, b) => a.date.localeCompare(b.date))[0];
    add({ id: "s:order", kind: "settings", title: "Snack order time", sub: `Office · ${t ? ampm(t.orderAt) : "3:30 pm"} by default`, icon: "⏰", keywords: "setting snack order time cutoff" }, { href: "/admin/office?tab=tea" });
    add({ id: "s:tea", kind: "settings", title: "Tea rounds", sub: t ? `Office · ${ampm(t.amAt)} (answers by ${ampm(t.amClose)}) and ${ampm(t.pmAt)} (by ${ampm(t.pmClose)})` : "Office · morning and afternoon", icon: "☕", keywords: "setting tea rounds time" }, { href: "/admin/office?tab=tea" });
    add({ id: "s:closed", kind: "settings", title: "Closed days", sub: `Office · ${next ? `next: ${dayLabel(next.date)}` : "none coming up"}`, icon: "📅", keywords: "setting closed days holiday" }, { href: "/admin/office" });
    add({ id: "s:shelf", kind: "settings", title: "Snack shelf", sub: `Office · ${snacks.data ? `${snacks.data.shelf.length} items` : "items and group deals"}`, icon: "🥟", keywords: "setting snack shelf deal minimum" }, { href: "/admin/office?tab=shelf&sub=shelf" });
    return { items, runs, suggested: suggested.slice(0, 6) };
  }, [overview.data, directory.data, claims.data, devices.data, events.data, announcements.data, snacks.data, times.data, closed.data, held, extend]);

  const groups = paletteGroups(items, q, scope, recent, suggested);
  const flat = flatten(groups);
  const cur = flat.length ? Math.min(at, flat.length - 1) : 0;
  const loading = !overview.data;

  const open = (item: PaletteItem) => {
    const r = runs.get(item.id);
    if (!r) return;
    const next = pushRecent(recent, item.id);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode: no recents */ }
    onClose();
    if (r.act) r.act();
    else if (r.external && r.href) window.location.assign(r.href);
    else if (r.href) router.push(r.href);
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt(moveIndex(cur, e.key === "ArrowDown" ? 1 : -1, flat.length)); }
    else if (e.key === "Enter") { e.preventDefault(); if (flat[cur]) open(flat[cur]); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "Backspace" && !q && scope !== "all") setScope("all");
  };
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [cur, q, scope]);

  return (
    <div className="ck-wrap">
      <div className="ck-scrim" onClick={onClose} aria-hidden="true" />
      <div className="ck-panel" role="dialog" aria-modal="true" aria-label="Jump to">
        <div className="ck-search">
          <span aria-hidden="true" className="ck-glass">🔍</span>
          <input ref={input} className="ck-input" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={onKey}
            role="combobox" aria-expanded="true" aria-controls="ck-list" aria-autocomplete="list" aria-activedescendant={flat[cur] ? `ck-o-${cur}` : undefined}
            aria-label="Jump to a person, claim, device, event, page, setting, or type an action" placeholder="Jump to a person, claim, device, event, page, setting… or type an action" />
          <button type="button" className="ck-esc" onClick={onClose}><kbd>Esc</kbd><span className="vh">Close</span></button>
        </div>
        <div className="ck-scopes" role="group" aria-label="Look in">
          {([["all", "All"], ...PALETTE_KINDS] as [PaletteScope, string][]).map(([k, label]) => (
            <button key={k} type="button" className="ck-scope" aria-pressed={scope === k} onClick={() => { setScope(k); setAt(0); input.current?.focus(); }}>{label}</button>
          ))}
        </div>
        <div className="ck-list" id="ck-list" role="listbox" aria-label="Results" ref={list}>
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <div className="ck-group" aria-hidden="true">{g.label.toUpperCase()}</div>
              {g.items.map((i) => {
                const n = flat.indexOf(i), on = n === cur, [a, b, c] = splitMatch(i.title, q);
                return (
                  <div key={i.id} id={`ck-o-${n}`} role="option" aria-selected={on} className="ck-row" data-on={on || undefined}
                    onMouseMove={() => { if (!on) setAt(n); }} onClick={() => open(i)}>
                    <span className="ck-ic" data-person={i.kind === "people" || undefined} style={{ background: i.tint ?? KIND_TINT[i.kind] }} aria-hidden="true">{i.initials ?? i.icon}</span>
                    <span className="ck-text"><b>{a}{b && <mark>{b}</mark>}{c}</b><span className="m3-small">{i.sub}</span></span>
                    {i.tag && <span className="ck-tag" data-sends={i.tag === "Sends" || undefined}>{i.tag}</span>}
                    <span className="ck-enter" aria-hidden="true">{on ? "↵" : ""}</span>
                  </div>
                );
              })}
            </div>
          ))}
          {!flat.length && (loading
            ? <div className="ck-empty" aria-busy="true">Loading…</div>
            : <div className="ck-empty">{q.trim() ? `Nothing matches “${q.trim()}”. Try a first name, a device or a page.` : "Nothing here yet."}</div>)}
        </div>
        <div className="ck-foot m3-small">
          <span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>↵</kbd> open or do</span><span><kbd>Esc</kbd> close</span>
          <span className="ck-grow" />
          <button type="button" className="ck-audit" onClick={() => { onClose(); router.push("/admin/audit"); }}>Audit log ›</button>
        </div>
      </div>
    </div>
  );
}
