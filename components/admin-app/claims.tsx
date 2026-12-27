"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/m3";
import { StatusTag } from "@/components/claims/claim-ui";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { adminTotals, byPerson, dayLabel, daysWaiting, istDay, possibleRepeats, rupees, STATUS_LABEL } from "@/lib/claims";
import { useAdminClaimAction, useAdminClaims, type AdminClaim, type AdminClaimInput } from "@/lib/queries";
import { ClaimConfirm, ClaimPanel, type Ask } from "./claims-panel";
import { isTyping, useWide } from "./inbox";
import { Loading, PageHead, useMe } from "./ui";

// Admin › Claims (board AdminClaims): what's waiting, a sortable table, the claim and its bill in a
// side panel, and a confirm before every decision (never your own; each claim is decided once).
// Several claims can be approved, or marked paid with one reference, together. A month's approved
// and paid claims export as CSV. Filter, sort, month and the open claim live in the address.

type Show = "review" | "approved" | "paid" | "rejected" | "all";
type Col = "amt" | "name" | "spent" | "wait";
const SHOWS: [Show, string][] = [["review", "To review"], ["approved", "To pay"], ["paid", "Paid"], ["rejected", "Rejected"], ["all", "All"]];
const IN: Record<Show, (c: AdminClaim) => boolean> = {
  review: (c) => c.status === "submitted", approved: (c) => c.status === "approved", paid: (c) => c.status === "paid",
  rejected: (c) => c.status === "rejected" || c.status === "withdrawn", all: () => true,
};
const COLS: [Col, string][] = [["amt", "Amount"], ["name", "Person · what for"], ["spent", "Spent"], ["wait", "Waiting"]];
const EMPTY: Record<Show, [string, string, string]> = {
  review: ["🎉", "Nothing to review.", "New claims land here with their bill."],
  approved: ["✅", "Nothing to pay.", "Approved claims wait here until you mark them paid."],
  paid: ["🧾", "No claims here.", ""], rejected: ["🧾", "No claims here.", ""],
  all: ["🧾", "No claims yet.", "When people send claims, they show up here."],
};
const monthLabel = (m: string, year = true) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", month: "long", ...(year ? { year: "numeric" } : {}) });
const plural = (n: number, one = "claim") => `${n} ${one}${n === 1 ? "" : "s"}`;

export function ClaimsAdmin() {
  const q = useAdminClaims();
  const act = useAdminClaimAction();
  const me = useMe().toLowerCase();
  const wide = useWide();
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const thisMonth = istDay(new Date().toISOString()).slice(0, 7);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => { const d = new Date(`${thisMonth}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); }), [thisMonth]);
  const show = SHOWS.find(([k]) => k === params.get("show"))?.[0] ?? "review";
  const [sortCol, sortDir] = ((params.get("sort") ?? "wait-desc").split("-") as [Col, string]);
  const sort = { col: COLS.some(([k]) => k === sortCol) ? sortCol : "wait" as Col, dir: sortDir === "asc" ? 1 : -1 };
  const month = months.includes(params.get("month") ?? "") ? params.get("month")! : thisMonth;
  const openId = params.get("claim");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [bulkRef, setBulkRef] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [rejecting, setRejecting] = useState(false);

  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    replace(`/admin/claims${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const all = useMemo(() => q.data ?? [], [q.data]);
  const now = useMemo(() => Date.now(), [q.dataUpdatedAt]);
  const own = (c: AdminClaim) => c.email.toLowerCase() === me;
  const kindOf = (c: AdminClaim | undefined) => (!c || own(c) ? null : c.status === "submitted" ? "approve" : c.status === "approved" ? "pay" : null);
  const repeats = useMemo(() => possibleRepeats(all), [all]);
  const totals = useMemo(() => adminTotals(all, month, now), [all, month, now]);
  const people = useMemo(() => byPerson(all, month), [all, month]);
  const list = useMemo(() => {
    const key: Record<Col, (c: AdminClaim) => string | number> = {
      amt: (c) => c.amountPaise, name: (c) => c.name.toLowerCase(), spent: (c) => c.spentAt, wait: (c) => daysWaiting(c, now) ?? -1,
    };
    return all.filter(IN[show]).sort((a, b) => { const x = key[sort.col](a), y = key[sort.col](b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || b.createdAt.localeCompare(a.createdAt); });
  }, [all, show, sort.col, sort.dir, now]);
  const open = all.find((c) => c.id === openId) ?? null;
  const pos = open ? list.findIndex((c) => c.id === open.id) + 1 : 0;

  // Selection: one kind at a time, only what's on screen, and cleared when the filter changes.
  useEffect(() => { setChecked(new Set()); setBulkRef(""); }, [show]);
  useEffect(() => { setRejecting(false); }, [openId]);
  const picked = list.filter((c) => checked.has(c.id) && kindOf(c));
  const bulkKind = picked.length ? kindOf(picked[0]) : null;
  const headKind = show === "review" ? "approve" : show === "approved" ? "pay" : null;
  const selectable = headKind ? list.filter((c) => kindOf(c) === headKind) : [];
  const allOn = selectable.length > 0 && selectable.every((c) => checked.has(c.id));
  const toggle = (c: AdminClaim) => {
    const k = kindOf(c); if (!k) return;
    const next = bulkKind && bulkKind !== k ? new Set<string>() : new Set(checked);
    if (next.has(c.id)) next.delete(c.id); else next.add(c.id);
    setChecked(next);
  };

  const openClaim = (id: string | null) => setParams({ claim: id });
  const step = (d: number) => { if (!list.length) return; const i = list.findIndex((c) => c.id === openId); openClaim(list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + d))].id); };

  const confirm = () => {
    if (!ask || act.isPending) return;
    const ids = ask.claims.map((c) => c.id);
    const input: AdminClaimInput = ask.claims.length > 1
      ? { action: ask.kind === "paid" ? "paid" : "approve", ids, ...(ask.kind === "paid" ? { paidRef: ask.ref } : {}) }
      : ask.kind === "reject" ? { action: "reject", id: ids[0], reason: ask.reason }
      : ask.kind === "paid" ? { action: "paid", id: ids[0], paidRef: ask.ref } : { action: "approve", id: ids[0] };
    // The next claim in this list, for when the decided one leaves it.
    const rest = list.filter((c) => !ids.includes(c.id));
    const at = Math.max(0, list.findIndex((c) => c.id === openId));
    act.mutate(input, {
      onSuccess: (r) => {
        toast(r?.message ?? "Saved");
        const skipped = new Set((r?.skipped ?? []).map((s) => s.id));
        setChecked(skipped);
        if (!skipped.size) setBulkRef("");
        setAsk(null); setRejecting(false);
        if (openId && ids.includes(openId)) openClaim(rest.length ? rest[Math.min(at, rest.length - 1)].id : null);
      },
      onError: (e) => { toast.error(e.message); setAsk(null); void q.refetch(); },
    });
  };

  // j/k move · a approve · r reject · x select · Esc close. Never while typing, in a dialog or a
  // sheet, or with a modifier held; "a" and "r" only open the confirm or the reason.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || isTyping(e.target)) return;
      if (ask || document.querySelector("dialog[open], .m3-sheet-wrap")) return;
      const k = e.key;
      if (k === "j") step(1);
      else if (k === "k") step(-1);
      else if (k === "a" && open && open.status === "submitted" && !own(open)) setAsk({ kind: "approve", claims: [open] });
      else if (k === "r" && open && open.status === "submitted" && !own(open)) setRejecting(true);
      else if (k === "x" && open) toggle(open);
      else if (k === "Escape" && open) { if (rejecting) setRejecting(false); else openClaim(null); }
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  });

  const head = (
    <PageHead title="Claims" eyebrow="Admin · Reimbursements" action={
      <span className="cl-head-tools">
        <label htmlFor="cl-month" className="sr-only">Month</label>
        <select id="cl-month" className="m3a-field" value={month} onChange={(e) => setParams({ month: e.target.value === thisMonth ? null : e.target.value })}>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        <a href={`/api/admin/claims?format=csv&month=${month}`} className="m3-btn m3-btn-outlined" style={{ height: 40 }}><Download size={16} aria-hidden="true" />Export CSV</a>
        <Link href="/admin/review?q=claims&from=claims" className="m3-btn m3-btn-tonal" style={{ height: 40 }}>Review one by one ›</Link>
      </span>
    } />
  );
  if (!q.data) return <>{head}<Loading what="claims" error={q.error} onRetry={() => q.refetch()} /></>;

  const monthOf = (c: AdminClaim) => { const p = people.find((x) => x.email.toLowerCase() === c.email.toLowerCase()); return p ? { label: monthLabel(month, false), total: p.total, n: p.n, paid: p.paid } : null; };
  const [icon, emptyTitle, emptySub] = EMPTY[all.length ? show : "all"];
  const cards: [Show, string, string, string, string][] = [
    ["review", rupees(totals.review.paise), "to approve", `${plural(totals.review.n)}${totals.review.n ? ` · oldest ${totals.review.oldest} d` : ""}`, "#8A4A00"],
    ["approved", rupees(totals.pay.paise), "to pay", `${plural(totals.pay.n)} approved`, "#006493"],
    ["paid", rupees(totals.paid.paise), `paid for ${monthLabel(month, false)} spending`, plural(totals.paid.n), "#2E7D4F"],
  ];

  return (
    <>
      {head}
      <div className="cl-admin">
        <div className="cl-admin-main">
          <section className="cl-admin-totals" aria-label="Totals">
            {cards.map(([f, amt, label, sub, color]) => (
              <button key={f} type="button" className="cl-admin-total" aria-pressed={show === f} onClick={() => setParams({ show: f === "review" ? null : f })}>
                <b className="cl-num" style={{ color }}>{amt}</b><span className="cl-admin-total-label">{label}</span><span className="m3-small">{sub}</span>
              </button>
            ))}
          </section>

          <div className="cl-admin-bar">
            <span className="cl-chips" role="group" aria-label="Show">
              {SHOWS.map(([k, label]) => <button key={k} type="button" className="cl-chip" aria-pressed={show === k} onClick={() => setParams({ show: k === "review" ? null : k })}>{label} · {all.filter(IN[k]).length}</button>)}
            </span>
            {wide && <span className="m3-small cl-keys">j / k move · a approve · r reject · x select · Esc close</span>}
          </div>

          {picked.length > 0 && (
            <div className="cl-bulk" role="region" aria-label="Selected claims">
              <b className="cl-num">{picked.length} selected · {rupees(picked.reduce((a, c) => a + c.amountPaise, 0))}</b>
              <span style={{ flex: 1 }} />
              {bulkKind === "pay"
                ? <input className="cl-bulk-ref" maxLength={80} placeholder="One payment reference (optional)" aria-label="Payment reference for all selected" value={bulkRef} onChange={(e) => setBulkRef(e.target.value)} />
                : <span className="cl-bulk-note">Bills checked? Approving can't be undone.</span>}
              <button type="button" className="m3-btn cl-bulk-go" onClick={() => setAsk(bulkKind === "pay" ? { kind: "paid", claims: picked, ref: bulkRef.trim() } : { kind: "approve", claims: picked })}>
                {bulkKind === "pay" ? `Mark ${picked.length} paid…` : `Approve ${picked.length}…`}
              </button>
              <button type="button" className="m3-btn m3-btn-text cl-bulk-clear" onClick={() => setChecked(new Set())}>Clear</button>
            </div>
          )}

          <section className="cl-table" aria-label="Claims">
            <div className="cl-tr cl-th">
              <span className="cl-ck-cell">{selectable.length > 0 && (
                <input type="checkbox" className="cl-ck" checked={allOn} aria-label={headKind === "approve" ? "Select every claim to approve" : "Select every claim to pay"}
                  onChange={() => setChecked(allOn ? new Set() : new Set(selectable.map((c) => c.id)))} />
              )}</span>
              {COLS.map(([k, label]) => (
                <button key={k} type="button" className={`cl-th-btn cl-col-${k}`} aria-sort={sort.col === k ? (sort.dir > 0 ? "ascending" : "descending") : undefined}
                  onClick={() => { const next = sort.col === k ? `${k}-${sort.dir > 0 ? "desc" : "asc"}` : `${k}-${k === "name" ? "asc" : "desc"}`; setParams({ sort: next === "wait-desc" ? null : next }); }}>
                  {label}<span aria-hidden="true">{sort.col === k ? (sort.dir > 0 ? "↑" : "↓") : "↕"}</span>
                </button>
              ))}
              <span className="cl-th-btn cl-col-st">Status</span>
            </div>
            {list.length === 0 ? (
              <div className="cl-admin-empty"><span aria-hidden="true" style={{ fontSize: 32 }}>{icon}</span><b>{emptyTitle}</b>{emptySub && <span className="m3-small">{emptySub}</span>}</div>
            ) : list.map((c) => {
              const wait = daysWaiting(c, now);
              const other = repeats.get(c.id);
              const rep = !!other && (c.status === "submitted" || c.status === "approved");
              return (
                <div key={c.id} className="cl-tr" data-open={c.id === openId ? "" : undefined} data-checked={checked.has(c.id) ? "" : undefined}>
                  <span className="cl-ck-cell">{kindOf(c) && (
                    <input type="checkbox" className="cl-ck" checked={checked.has(c.id)} aria-label={`Select ${rupees(c.amountPaise)} claim by ${c.name}`} onChange={() => toggle(c)} />
                  )}</span>
                  <button type="button" className="cl-tr-open" aria-label={`Open ${rupees(c.amountPaise)} claim by ${c.name}`} aria-current={c.id === openId ? "true" : undefined} onClick={() => openClaim(c.id)}>
                    <b className="cl-col-amt cl-num">{rupees(c.amountPaise)}</b>
                    <span className="cl-col-name">
                      <Avatar name={c.name} pic={c.pic} size={30} />
                      <span className="cl-who">
                        <span className="cl-who-top"><b>{c.name}</b>{own(c) && <span className="cl-mini" style={{ background: "#EBDCFF", color: "#20142F" }}>You</span>}{rep && <span className="cl-mini" title={`Same person, amount and day as another claim (${STATUS_LABEL[other.status]})`} style={{ background: "#FFDDB0", color: "#4A2800" }}>Possible repeat</span>}</span>
                        <span className="m3-small cl-who-sub">{c.category} · {c.purpose} · {dayLabel(c.spentAt)}</span>
                      </span>
                    </span>
                    <span className="cl-col-spent m3-small">{dayLabel(c.spentAt)}</span>
                    <span className="cl-col-wait m3-small cl-num" data-late={c.status === "submitted" && (wait ?? 0) >= 5 ? "" : undefined}>{wait === null ? "–" : wait === 0 ? "today" : `${wait} d`}</span>
                    <span className="cl-col-st"><StatusTag status={c.status} admin /></span>
                  </button>
                </div>
              );
            })}
          </section>

          {people.length > 0 && (
            <section className="cl-people" aria-label={`${monthLabel(month, false)} by person`}>
              <div className="cl-people-head"><b>{monthLabel(month, false)} by person</b><span className="m3-small">Spent in {monthLabel(month, false)} · rejected and withdrawn left out</span></div>
              <div className="cl-people-grid">
                {people.map((p) => {
                  const { name, pic } = p.claims[0];
                  return (
                    <button key={p.email} type="button" className="cl-person" aria-current={open && open.email.toLowerCase() === p.email.toLowerCase() ? "true" : undefined}
                      onClick={() => { const newest = [...p.claims].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]; setParams({ show: "all", claim: newest?.id ?? null }); }}>
                      <Avatar name={name} pic={pic} size={26} />
                      <span className="cl-person-text"><b>{name}</b><span className="m3-small">{plural(p.n)}{p.paid ? ` · ${rupees(p.paid)} paid` : ""}{p.toPay ? ` · ${rupees(p.toPay)} to pay` : ""}</span></span>
                      <b className="cl-num">{rupees(p.total)}</b>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {open && (
          <ClaimPanel key={open.id} c={open} pos={pos} total={list.length} repeat={repeats.get(open.id) ?? null} month={monthOf(open)}
            own={own(open)} rejecting={rejecting} setRejecting={setRejecting}
            onPrev={() => step(-1)} onNext={() => step(1)} onClose={() => openClaim(null)} onOpen={(id) => setParams({ show: "all", claim: id })} onAsk={setAsk} />
        )}
      </div>
      {ask && <ClaimConfirm ask={ask} repeats={repeats} busy={act.isPending} onCancel={() => setAsk(null)} onConfirm={confirm} />}
    </>
  );
}
