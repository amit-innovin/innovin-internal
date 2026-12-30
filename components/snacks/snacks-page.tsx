"use client";
// Tea & snacks (boards SnacksPhone / SnacksDesktop). Anyone can browse the menu; picking and
// tea are for people in the office today (a remote day doesn't count), and you can check in here. One snack
// each per day, anonymous: the server keeps picks against a keyed ref, and members only ever
// see counts on group deals. Phone below 1100px: one column, a pick bar and a Menu button;
// from 1100px a section rail, the menu, and your pick on the right.
import { useCallback, useEffect, useRef, useState } from "react";
import { Search as SearchIcon } from "lucide-react";
import { QueryState } from "@/components/m3";
import { AskAdmin } from "@/components/home/ask-admin";
import { useCheckIn } from "@/components/home/check-in";
import { useDays, useSnacks, useTea, type Snacks, type SnackRow, type Tea } from "@/lib/queries";
import { DealSheet } from "./deal-sheet";
import { useSnackPick } from "./use-pick";
import { Ideas } from "./ideas";
import { countdown, FilterChips, MenuHead, MenuRow, MenuSection, menuSections, NO_FILTERS, useNow, type Filters, type SectionKey } from "./menu";
import { Jumper, PickBar, PickCard, Rail, type Jump } from "./pick-bar";
import { clock, TeaStrip } from "./tea";

function Gate({ remote }: { remote: boolean }) {
  const c = useCheckIn();
  return (
    <section className="sn-gate" aria-labelledby="sn-gate-h">
      <span className="sn-gate-pin sn-desk-only" aria-hidden="true">📍</span>
      <span className="sn-gate-text">
        <b id="sn-gate-h">Check in at the office to pick</b>
        <span>{c.step === "outside" ? `${c.problem?.title}. Tea and snacks are for people in the office today.` : c.problem ? c.problem.body : remote ? "You’re remote today. Tea and snacks are for people in the office; came in after all? Check in." : "You can browse the menu; picking and tea are for people in the office today."}</span>
      </span>
      <span className="sn-gate-acts">
        <button type="button" className="sn-btn sn-gate-office" disabled={c.busy} onClick={() => void c.checkIn()}>{c.busy ? "Checking…" : remote ? "I’m in the office" : "In the office"}</button>
        {c.problem?.canAsk && <AskAdmin className="sn-btn sn-gate-remote" />}
      </span>
    </section>
  );
}

type Search = { q: string; setQ: (q: string) => void; open: boolean; setOpen: (open: boolean) => void };

export function SnacksPage() {
  const days = useDays();
  const tea = useTea();
  const snacks = useSnacks();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const search: Search = { q, setQ, open, setOpen };
  const ready = days.data && snacks.data;
  const total = snacks.data?.shelf.filter((x) => !x.offToday).length ?? 0;
  return (
    <div className="m3 m3-page m3-today sn-page">
      <header className="sn-head">
        <span className="sn-head-title"><span className="sn-eyebrow">Daily office perks</span><h1 className="td-h1">Tea &amp; snacks</h1></span>
        {ready && total > 0 && (
          <>
            <span className="sn-desk-only sn-head-search"><SearchField search={search} id="sn-q-desk" total={total} desk /></span>
            <button type="button" className="sn-search-toggle" aria-label="Search snacks" aria-pressed={open} onClick={() => { if (open) setQ(""); setOpen(!open); }}><SearchIcon size={20} aria-hidden="true" /></button>
          </>
        )}
      </header>
      {!ready ? <QueryState error={days.error ?? snacks.error} onRetry={() => { days.refetch(); snacks.refetch(); }} what="tea & snacks" />
        : <Menu snacks={snacks.data} mode={days.data?.me?.mode ?? null} tea={tea.data} search={search} refetch={snacks.refetch} />}
    </div>
  );
}

// Desktop: always in the title row, "/" focuses it. Phone: under the menu card, behind the search button.
function SearchField({ search, id, total, desk }: { search: Search; id: string; total: number; desk?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!desk) { ref.current?.focus(); return; }
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (!ref.current || ref.current.getClientRects().length === 0) return;
      e.preventDefault();
      ref.current.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [desk]);
  return (
    <label className="sn-search" htmlFor={id}>
      <SearchIcon size={18} aria-hidden="true" />
      <input id={id} ref={ref} value={search.q} onChange={(e) => search.setQ(e.target.value)} placeholder={`Search ${total} snacks`} aria-label="Search the snack menu" autoComplete="off" />
      {search.q ? <button type="button" onClick={() => search.setQ("")}>Clear</button> : desk && <kbd>/</kbd>}
    </label>
  );
}

function Menu({ snacks, mode, tea, search, refetch }: { snacks: Snacks; mode: "office" | "remote" | null; tea: Tea | undefined; search: Search; refetch: () => unknown }) {
  const now = useNow();
  const { today } = snacks;
  const { q, setQ } = search;
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [toggled, setToggled] = useState<Partial<Record<SectionKey, boolean>>>({});
  const [dealId, setDealId] = useState<string | null>(null);
  const [jumper, setJumper] = useState(false);
  const gated = mode !== "office";
  const canPick = !gated && today.open;
  const menu = menuSections(snacks, q, filters);
  const mine = snacks.shelf.find((x) => x.id === today.mine) ?? null;
  const byId = (id: string | null) => snacks.shelf.find((x) => x.id === id) ?? null;

  // When the countdown runs out, ask the server: it decides when picks close.
  const expired = today.open && countdown(today, now).tone === "closed";
  useEffect(() => { if (expired) void refetch(); }, [expired, refetch]);

  const pick = useSnackPick();
  const prev = { mine: today.mine, backup: today.backup, name: mine?.name ?? null };
  const choose = (x: SnackRow) => {
    if (!canPick) return;
    if (today.mine === x.id) return pick({ id: x.id, action: "unpick", name: x.name, prev });
    if (x.min) return setDealId(x.id);
    pick({ id: x.id, action: "pick", name: x.name, prev });
  };
  const deal = byId(dealId);
  const backups = menu.all.filter((x) => !x.min);

  const isOpen = (key: SectionKey, n: number) => {
    if (key in toggled) return !!toggled[key];
    // Open by default: Popular, the section with your pick, everything while filtering, or a short menu.
    return key === "popular" || menu.filtering || (!!mine && (mine.section ?? "other") === key) || menu.sections.length <= 2 || n <= 4;
  };
  const jumpTo = useCallback((id: string) => {
    if (id !== "ideas") setToggled((t) => ({ ...t, [id]: true }));
    requestAnimationFrame(() => document.getElementById(`sn-sec-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, []);
  const see = (x: SnackRow) => {
    // Clear search and filters if they hide it, then open its section.
    if (!menu.shown.some((s) => s.id === x.id)) { setFilters(NO_FILTERS); setQ(""); }
    setToggled((t) => ({ ...t, [(x.section ?? "other") as SectionKey]: true }));
    requestAnimationFrame(() => document.getElementById(`sn-item-${x.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  const jumps: Jump[] = [...menu.sections.map((s) => ({ id: s.key, label: s.title, n: s.items.length })), { id: "ideas", label: "Ideas", n: snacks.suggestions.length }];
  const why = gated ? "Check in at the office to pick" : !today.open ? "Ordering is closed" : "";

  if (snacks.shelf.filter((x) => !x.offToday).length === 0) return (
    <>
      {gated && <Gate remote={mode === "remote"} />}
      {tea && <TeaStrip tea={tea} locked={gated} />}
      <section className="sn-card sn-empty-menu"><b>No snacks on today&apos;s menu yet</b><span className="sn-xs">An admin adds them in the morning. Suggest one below.</span></section>
      <Ideas list={snacks.suggestions} />
    </>
  );

  return (
    <>
      {gated && <Gate remote={mode === "remote"} />}
      <div className="sn-grid">
        <Rail jumps={jumps} note={menu.filtering ? `${menu.shown.length} of ${menu.all.length} match` : `${menu.all.length} snacks today`} onJump={jumpTo} />
        <div className="sn-centre">
          {tea && <TeaStrip tea={tea} locked={gated} />}
          <MenuHead snacks={snacks} now={now} teaAt={tea ? clock(tea.times.pm) : null} />
          {search.open && <div className="sn-phone-only"><SearchField search={search} id="sn-q-phone" total={menu.all.length} /></div>}
          <div className="sn-sticky"><FilterChips value={filters} onChange={setFilters} /></div>
          {menu.sections.map((s) => {
            const open = isOpen(s.key, s.items.length);
            return (
              <MenuSection key={s.key} id={`sn-sec-${s.key}`} title={s.title} items={s.items} open={open} onToggle={() => setToggled((t) => ({ ...t, [s.key]: !open }))}>
                {s.items.map((x) => <MenuRow key={x.id} item={x} mine={today.mine === x.id} popular={menu.popular.has(x.id)} canPick={canPick} why={why} onPick={() => choose(x)} anchor={s.key !== "popular"} />)}
              </MenuSection>
            );
          })}
          {menu.sections.length === 0 && (
            <div className="sn-card sn-nomatch">Nothing matches. <button type="button" onClick={() => { setFilters(NO_FILTERS); setQ(""); }}>Clear filters</button></div>
          )}
          <Ideas list={snacks.suggestions} />
        </div>
        <aside className="sn-aside">
          <PickCard snacks={snacks} tea={tea} gated={gated} now={now} onSee={see} onRemove={() => mine && pick({ id: mine.id, action: "unpick", name: mine.name, prev })} />
        </aside>
      </div>
      <div className="sn-phone-dock">
        <Jumper jumps={jumps} open={jumper} onOpen={() => setJumper(true)} onClose={() => setJumper(false)} onJump={jumpTo} />
        <PickBar snacks={snacks} gated={gated} now={now} onSee={see} onMenu={() => setJumper(true)} />
      </div>
      <DealSheet deal={deal} backups={backups} initialBackup={today.mine === dealId ? today.backup : null} orderAt={today.orderAt}
        joinedAlready={today.mine === dealId} onClose={() => setDealId(null)}
        onJoin={(backup) => { const x = deal!; setDealId(null); pick({ id: x.id, action: "pick", backup, name: x.name, prev }); }} />
    </>
  );
}
