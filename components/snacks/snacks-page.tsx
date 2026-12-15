"use client";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Search, X } from "lucide-react";
import { QueryState } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useCheckIn } from "@/components/home/check-in";
import { useInstantAction } from "@/lib/actions";
import { useDays, useSnacks, useSnackWrite, useTea, type SnackRow, type Snacks, type Tea } from "@/lib/queries";
import { SNACK_SECTIONS } from "@/lib/snacks-rules";
import { SnackThumb } from "./snack-images";

// Tea & snacks (canvas: SnacksPhone / SnacksDesktop). Today's snack is a menu: sections, prices and
// veg marks, one pick each, switchable until the order goes in, and nobody sees who picked what.
// Tea and picking need you marked in today; anyone can browse and suggest. Filters live in the URL.

const FILTERS = [["veg", "Veg only"], ["under30", "Under ₹30"], ["bakery", "Bakery"]] as const;
type FilterKey = (typeof FILTERS)[number][0];
const pass: Record<FilterKey, (x: SnackRow) => boolean> = {
  veg: (x) => x.veg === true,
  under30: (x) => x.priceRupees !== null && x.priceRupees < 30,
  bakery: (x) => x.section === "bakery",
};
// Up to this many items, every section starts open; beyond it, only the ones that matter.
const ALL_OPEN = 12;

// "3:30 pm" and "4:00", as the boards say them.
const ampm = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const short = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}`; };
const istNowSec = (ms: number) => { const d = new Date(ms + 5.5 * 3_600_000); return d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds(); };
const toSec = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 3600 + m * 60; };
// "4h 28m", "12m 05s".
function left(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${String(s).padStart(2, "0")}s`;
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 1100px)");
    const on = () => setWide(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return wide;
}

type PickVars = { id: string; action: "pick" | "unpick"; name: string; was: string | null; wasName: string | null };
function usePick() {
  return useInstantAction<PickVars, Snacks>({
    feature: "snacks",
    queryKey: ["snacks"],
    request: (v) => ({ url: "/api/snacks", method: "PATCH", json: { id: v.id, action: v.action } }),
    apply: (d, v) => (d ? { ...d, today: { ...d.today, mine: v.action === "pick" ? v.id : null } } : d),
    // Undo puts back what you had: your earlier pick, or none.
    reverse: (v) => (v.was ? { id: v.was, action: "pick", name: v.wasName ?? "", was: v.action === "pick" ? v.id : null, wasName: v.name }
      : v.action === "pick" ? { id: v.id, action: "unpick", name: v.name, was: v.id, wasName: v.name } : null),
    message: (v) => (v.action === "unpick" ? "Removed your pick" : v.was ? `Switched to ${v.name}` : `Picked ${v.name}`),
  });
}

type TeaVars = { round: "am" | "pm"; going: boolean | null; was: boolean | null };
function useTeaAnswer() {
  return useInstantAction<TeaVars, Tea>({
    feature: "snacks",
    queryKey: ["tea"],
    request: (v) => ({ url: "/api/tea", method: "POST", json: { round: v.round, going: v.going } }),
    apply: (d, v) => (d ? { ...d, mine: v.going } : d),
    reverse: (v) => ({ ...v, going: v.was, was: v.going }),
    message: (v) => (v.going === true ? "You're on the tea list" : v.going === false ? "Skipping tea" : "Answer taken back"),
    also: [["notifications"]],
    // The round closed or moved on while the page was open: the refetch shows it; not an error.
    quiet: (status) => status === 409,
  });
}

function VegMark({ veg }: { veg: boolean | null }) {
  if (veg === null) return null;
  const c = veg ? "#2E7D4F" : "#B3261E";
  return <span className="sk-veg" style={{ borderColor: c }} role="img" aria-label={veg ? "Veg" : "Non-veg"}><i style={{ background: c }} /></span>;
}

function TeaStrip({ tea, gated }: { tea: Tea; gated: boolean }) {
  const answer = useTeaAnswer();
  const r = tea.round;
  if (!r) return null;
  const at = short(r.at), close = short(r.closesAt);
  const served = r.id === "pm" ? ` · ${short(tea.times.am)} round served` : "";
  const title = tea.mine === true ? `On the ${at} tea list` : tea.mine === false ? `Skipping ${at} tea` : `Tea at ${at}?`;
  const line = !r.open ? `Answers closed at ${close}${served}` : `${tea.mine === null ? "Answer" : "Change"} by ${close}${served}`;
  const go = (going: boolean | null) => answer({ round: r.id, going, was: tea.mine });
  return (
    <section aria-label="Tea" className="sk-tea">
      <span aria-hidden="true" className={`sk-tea-ic${tea.mine ? " on" : ""}`}>☕</span>
      <span className="sk-tea-text"><b>{title}</b><span>{line}</span></span>
      {r.open && !gated && tea.mine === null && (
        <span className="sk-tea-acts">
          <button type="button" className="sk-btn" onClick={() => go(true)}>Yes</button>
          <button type="button" className="sk-btn sk-btn-out" onClick={() => go(false)}>Skip</button>
        </span>
      )}
      {r.open && !gated && tea.mine !== null && <button type="button" className="sk-btn sk-btn-text" onClick={() => go(null)}>Change</button>}
    </section>
  );
}

function Gate() {
  const check = useCheckIn();
  return (
    <section aria-labelledby="sk-gate" className="sk-gate">
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <b id="sk-gate">Mark attendance to pick</b>
        <span className="sk-xs">You can browse the menu; picking and tea need you marked in today.</span>
      </span>
      <span className="sk-gate-acts">
        <button type="button" className="sk-btn" disabled={check.busy} onClick={() => void check.checkIn()}>In the office</button>
        {check.canRemote && <button type="button" className="sk-btn sk-btn-out" disabled={check.busy} onClick={() => check.checkInRemote()}>Remote</button>}
      </span>
      {check.problem && <p role="alert" className="sk-xs" style={{ margin: 0, color: "var(--m3-error)" }}><b>{check.problem.title}</b> {check.problem.body}</p>}
    </section>
  );
}

function ItemRow({ x, mine, canPick, onPick }: { x: SnackRow; mine: boolean; canPick: boolean; onPick: () => void }) {
  const price = x.priceRupees !== null ? `₹${x.priceRupees}` : null;
  return (
    <div className={`sk-item${mine ? " mine" : ""}`}>
      <SnackThumb name={x.name} size={56} radius={14} />
      <span className="sk-item-main">
        <span className="sk-item-name"><VegMark veg={x.veg} /><b>{x.name}</b>{x.popular && <span className="sk-star" role="img" aria-label="Popular">★</span>}</span>
        {(price || x.note) && <span className="sk-xs">{price && <b className="sk-price">{price}</b>}{price && x.note ? " · " : ""}{x.note}</span>}
      </span>
      <button type="button" className={`sk-pick${mine ? " on" : ""}`} aria-pressed={mine} disabled={!canPick}
        aria-label={`${mine ? "Picked: " : "Pick "}${x.name}${price ? `, ${price}` : ""}`} onClick={onPick}>
        {mine ? "✓ PICKED" : "PICK"}
      </button>
    </div>
  );
}

function Ideas({ list }: { list: SnackRow[] }) {
  const vote = useSnackWrite<{ id: string; action: "vote" }>("PATCH");
  const add = useSnackWrite<{ name: string }>("POST");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const name = draft.trim();
  return (
    <section id="sk-sec-ideas" aria-labelledby="sk-ideas-h" className="sk-card sk-ideas">
      <div className="sk-ideas-head"><h2 id="sk-ideas-h">Didn&apos;t find it? Ideas ({list.length})</h2><span className="sk-xs">Anonymous</span></div>
      {list.map((i) => (
        <div key={i.id} className="sk-idea">
          <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{i.name}</span>
          <button type="button" className={`sk-vote${i.mine ? " on" : ""}`} aria-pressed={i.mine} aria-label={`Me too: ${i.name}, ${i.votes} so far`} disabled={vote.isPending}
            onClick={() => vote.mutate({ id: i.id, action: "vote" })}>▲ {i.votes}</button>
        </div>
      ))}
      <form className="sk-idea-add" onSubmit={(e) => { e.preventDefault(); if (!name) return; add.mutate({ name }, { onSuccess: () => { setDraft(""); setNote("Added. Nobody can see it was you."); }, onError: (err) => setNote(err.message) }); }}>
        <input value={draft} maxLength={60} onChange={(e) => { setDraft(e.target.value); setNote(""); }} placeholder="Suggest a snack" aria-label="Suggest a snack" className="sk-input" />
        <button type="submit" className="sk-btn" disabled={!name || add.isPending}>Add</button>
      </form>
      {note && <span role="status" className="sk-xs">{note}</span>}
    </section>
  );
}

export function SnacksPage() {
  const days = useDays();
  const tea = useTea();
  const snacks = useSnacks();
  const pick = usePick();
  const wide = useWide();
  const now = useNow(1000);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [jumper, setJumper] = useState(false);

  const filters = useMemo(() => new Set((params.get("f") ?? "").split(",").filter((k): k is FilterKey => FILTERS.some(([f]) => f === k))), [params]);
  const setFilter = (k: FilterKey) => {
    const next = new Set(filters);
    if (next.has(k)) next.delete(k); else next.add(k);
    const qs = [...next].join(",");
    router.replace(qs ? `${pathname}?f=${qs}` : pathname, { scroll: false });
  };

  if (!days.data || !snacks.data) return (
    <div className="m3 m3-page sk-page"><QueryState error={days.error ?? snacks.error} onRetry={() => { days.refetch(); snacks.refetch(); }} what="tea & snacks" /></div>
  );

  const s = snacks.data;
  const gated = !days.data.me;
  const t = s.today;
  const secLeft = Math.max(0, toSec(t.orderAt) - istNowSec(now));
  const open = t.open && secLeft > 0;
  const canPick = open && !gated;
  const mineX = s.shelf.find((x) => x.id === t.mine) ?? null;
  const query = q.trim().toLowerCase();
  const filtering = filters.size > 0 || !!query;
  const shown = s.shelf.filter((x) => [...filters].every((k) => pass[k](x)) && (!query || x.name.toLowerCase().includes(query)));
  const groups: { key: string; title: string; items: SnackRow[] }[] = [
    { key: "popular", title: "Popular today", items: shown.filter((x) => x.popular) },
    ...SNACK_SECTIONS.map(([k, title]) => ({ key: k as string, title, items: shown.filter((x) => x.section === k) })),
    { key: "more", title: "More", items: shown.filter((x) => !x.section) },
  ].filter((g) => g.items.length);
  const isOpen = (key: string) => {
    const dflt = s.shelf.length <= ALL_OPEN || filtering || key === "popular" || (mineX ? (mineX.section ?? "more") === key : false);
    return toggled[key] === undefined ? dflt : toggled[key];
  };
  const jump = (key: string) => {
    setJumper(false);
    if (key !== "ideas") setToggled((o) => ({ ...o, [key]: true }));
    requestAnimationFrame(() => document.getElementById(`sk-sec-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const choose = (x: SnackRow) => {
    if (!canPick) return;
    if (t.mine === x.id) pick({ id: x.id, action: "unpick", name: x.name, was: x.id, wasName: x.name });
    else pick({ id: x.id, action: "pick", name: x.name, was: t.mine, wasName: mineX?.name ?? null });
  };

  const countdown = t.ordered ? "Order placed" : open ? `Order in ${left(secLeft)}` : "Picks closed";
  const cdColor = t.ordered ? "#2E7D4F" : open && secLeft < 600 ? "#BA1A1A" : open ? "#006493" : "var(--m3-on-surface-variant)";
  const after = !open && !gated;
  const result = !after ? null : mineX
    ? { title: t.ordered ? `You're getting ${mineX.name}` : `Your pick: ${mineX.name}`, line: t.ordered ? `It comes with the ${short(tea.data?.times.pm ?? "16:00")} tea.` : "Picks are closed. The order goes in soon.", got: true }
    : { title: "No snack for you today", line: "You didn't pick one. The menu opens again tomorrow.", got: false };
  const barTitle = after ? (mineX ? (t.ordered ? `Getting ${mineX.name}` : mineX.name) : "No snack today") : mineX ? `${mineX.name}${mineX.priceRupees !== null ? ` · ₹${mineX.priceRupees}` : ""}` : gated ? "Mark attendance to pick" : "No snack picked yet";
  const barSub = after ? (t.ordered ? "Order placed" : "Picks closed") : mineX ? `Your pick · switch any time before ${ampm(t.orderAt)}` : `Order goes in ${left(secLeft)}`;
  const teaLine = !tea.data?.round ? "Done for today" : tea.data.mine === true ? `On the ${short(tea.data.round.at)} list` : tea.data.mine === false ? "Skipping" : "Not answered";

  const searchBox = (
    <div className="sk-search">
      <Search size={18} aria-hidden="true" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${s.shelf.length} snacks`} aria-label="Search the snack menu" className="sk-search-in" />
      {q && <button type="button" className="sk-btn sk-btn-text" onClick={() => setQ("")}>Clear</button>}
    </div>
  );

  const sections = (
    <>
      {groups.map((g) => {
        const on = isOpen(g.key);
        return (
          <section key={g.key} id={`sk-sec-${g.key}`} aria-label={g.title} className="sk-card sk-sec">
            <button type="button" className="sk-sec-head" aria-expanded={on} onClick={() => setToggled((o) => ({ ...o, [g.key]: !on }))}>
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", textAlign: "left" }}>
                <b className="sk-sec-title">{g.title} <span className="sk-sec-n">({g.items.length})</span></b>
                {!on && <span className="sk-xs sk-sec-preview">{g.items.slice(0, 3).map((x) => x.name).join(", ")}{g.items.length > 3 ? "…" : ""}</span>}
              </span>
              <ChevronDown size={20} aria-hidden="true" className="sk-chev" style={{ transform: on ? "none" : "rotate(-90deg)" }} />
            </button>
            {on && g.items.map((x) => <ItemRow key={x.id} x={x} mine={t.mine === x.id} canPick={canPick} onPick={() => choose(x)} />)}
          </section>
        );
      })}
      {s.shelf.length === 0 && <div className="sk-card sk-empty">Nothing on today&apos;s menu yet.</div>}
      {s.shelf.length > 0 && groups.length === 0 && (
        <div className="sk-card sk-empty">Nothing matches. <button type="button" className="sk-btn sk-btn-text" onClick={() => { setQ(""); router.replace(pathname, { scroll: false }); }}>Clear filters</button></div>
      )}
    </>
  );

  const centre = (
    <div className="sk-centre">
      {gated && <Gate />}
      {tea.data && <TeaStrip tea={tea.data} gated={gated} />}
      <section aria-labelledby="sk-menu-h" className="sk-card sk-menu">
        <div className="sk-menu-head"><h2 id="sk-menu-h">Today&apos;s snack menu</h2><span className="sk-cd" style={{ color: cdColor }}>{countdown}</span></div>
        <div className="sk-meta"><span>⏱ Order at {ampm(t.orderAt)}</span><span aria-hidden="true">·</span><span>₹{s.coverRupees} a head</span><span aria-hidden="true">·</span><span>Nobody sees who picked what</span></div>
        {t.extendedMin > 0 && !t.ordered && <span className="sk-ext">Extended +{t.extendedMin} min by an admin</span>}
        {result && (
          <div className={`sk-result${result.got ? " got" : ""}`}>
            {mineX ? <SnackThumb name={mineX.name} size={44} radius={12} /> : <span aria-hidden="true" className="sk-result-ic">🍽️</span>}
            <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}><b>{result.title}</b><span className="sk-xs">{result.line}</span></span>
          </div>
        )}
      </section>
      {!wide && searching && searchBox}
      <div role="group" aria-label="Filters" className="sk-chips">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" className="sk-chip" aria-pressed={filters.has(k)} onClick={() => setFilter(k)}>{label}{filters.has(k) && <X size={14} aria-hidden="true" />}</button>
        ))}
      </div>
      {sections}
      <Ideas list={s.suggestions} />
    </div>
  );

  const head = (
    <header className="sk-head">
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}><span className="sk-eyebrow">Daily office perks</span><h1 className="sk-h1">Tea &amp; snacks</h1></span>
      {wide ? <div style={{ width: 360 }}>{searchBox}</div> : (
        <button type="button" className={`sk-search-btn${searching ? " on" : ""}`} aria-label="Search snacks" aria-pressed={searching} onClick={() => { setSearching(!searching); if (searching) setQ(""); }}><Search size={20} aria-hidden="true" /></button>
      )}
    </header>
  );

  const navList = [...groups.map((g) => ({ key: g.key, label: g.title, n: g.items.length })), { key: "ideas", label: "Ideas", n: s.suggestions.length }];

  if (wide) return (
    <div className="m3 m3-page sk-page">
      {head}
      <div className="sk-grid">
        <nav aria-label="Menu sections" className="sk-rail">
          {navList.map((n) => <button key={n.key} type="button" className="sk-rail-item" onClick={() => jump(n.key)}><span>{n.label}</span><span className="sk-xs">{n.n}</span></button>)}
        </nav>
        {centre}
        <aside aria-label="Your pick" className="sk-cart-wrap">
          <section className={`sk-card sk-cart${after ? " done" : mineX ? " mine" : ""}`}>
            <div className="sk-cart-head"><b>Your pick</b><span className="sk-xs">{t.ordered ? "Order placed" : open ? `${left(secLeft)} left` : "Picks closed"}</span></div>
            <div className="sk-cart-pick">
              {mineX ? <SnackThumb name={mineX.name} size={48} radius={12} /> : <span aria-hidden="true" className="sk-result-ic">🍽️</span>}
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}><b className="sk-cart-title">{barTitle}</b><span className="sk-xs">{barSub}</span></span>
            </div>
            {mineX && open && !gated && (
              <div className="sk-cart-acts">
                <button type="button" className="sk-btn sk-btn-tonal" onClick={() => jump(mineX.section ?? "more")}>See in menu</button>
                <button type="button" className="sk-btn sk-btn-out" onClick={() => choose(mineX)}>Remove</button>
              </div>
            )}
            {!mineX && !after && <span className="sk-xs">{gated ? "Mark attendance above to pick." : "Pick one snack from the menu."}</span>}
            <hr className="sk-hr" />
            <span className="sk-cart-tea"><span className="sk-xs">Tea</span><b>{teaLine}</b></span>
          </section>
        </aside>
      </div>
    </div>
  );

  return (
    <div className="m3 m3-page sk-page">
      {head}
      {centre}
      <button type="button" className={`sk-bar${after ? " done" : mineX ? " mine" : ""}`} onClick={() => (mineX && !after ? jump(mineX.section ?? "more") : setJumper(true))}>
        {mineX ? <SnackThumb name={mineX.name} size={40} radius={10} /> : <span aria-hidden="true" className="sk-bar-ic">🍽️</span>}
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", textAlign: "left" }}><b className="sk-bar-title">{barTitle}</b><span className="sk-bar-sub">{barSub}</span></span>
        {!after && <span className="sk-bar-cta">{mineX ? "See ›" : "Menu ›"}</span>}
      </button>
      <Sheet open={jumper} onClose={() => setJumper(false)} label="Menu">
        <h2 className="m3-title" style={{ margin: "0 0 8px", fontSize: 20 }}>Menu</h2>
        <nav aria-label="Menu sections" style={{ display: "flex", flexDirection: "column" }}>
          {navList.map((n) => <button key={n.key} type="button" className="sk-rail-item" onClick={() => jump(n.key)}><span>{n.label}</span><span className="sk-xs">{n.n}</span></button>)}
        </nav>
      </Sheet>
    </div>
  );
}
