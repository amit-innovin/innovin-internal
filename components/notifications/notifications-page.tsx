"use client";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, BellRing, Cake, CalendarCheck, CalendarDays, ChevronRight, Coffee, Hand, Heart, Lightbulb, Megaphone, MessageSquare, Receipt, Smartphone, Wifi, type LucideIcon } from "lucide-react";
import { QueryState } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useHeldSend, useInstantAction } from "@/lib/actions";
import { relativeTime } from "@/lib/format";
import type { Notification } from "@/lib/notifications";
import { queryKeys, useMarkNotificationsRead, useNotifications, type NotificationFeed } from "@/lib/queries";

// Notifications (canvas: NotificationsPhone / NotificationsDesktop). Grouped by day, filtered in the
// URL (?filter=), answered in place with Undo. What was new when you opened the page stays marked
// for a moment, then fades to read. From 1100px the selected notification opens in a pane.

type N = Notification;
type Group = "you" | "act" | "updates";
const KIND: Record<N["kind"], { icon: LucideIcon; bg: string; color: string; group: Group; label: string }> = {
  hi: { icon: Hand, bg: "#FFE08A", color: "#3D2E00", group: "you", label: "Say hi" },
  kudos: { icon: Heart, bg: "#FFD9E2", color: "#5C1130", group: "you", label: "Kudos" },
  wish: { icon: Cake, bg: "#FFD9E2", color: "#5C1130", group: "you", label: "Wishes" },
  tea: { icon: Coffee, bg: "#EBDCFF", color: "#20142F", group: "act", label: "Tea round" },
  checkin: { icon: BellRing, bg: "#FFF3CC", color: "#5C4300", group: "act", label: "Check in" },
  device: { icon: Smartphone, bg: "#CAE6FF", color: "#001E30", group: "act", label: "Devices" },
  event: { icon: CalendarDays, bg: "#D3E5F5", color: "#0C1D29", group: "updates", label: "Event" },
  claim: { icon: Receipt, bg: "#CDEBD6", color: "#0B3D1F", group: "updates", label: "Reimbursement" },
  announcement: { icon: Megaphone, bg: "#CAE6FF", color: "#001E30", group: "updates", label: "Announcement" },
  away: { icon: CalendarCheck, bg: "#CDEBD6", color: "#0B3D1F", group: "updates", label: "Leave" },
  grievance: { icon: MessageSquare, bg: "#DFE3E8", color: "#181C20", group: "updates", label: "Speak up" },
  feedback: { icon: Lightbulb, bg: "#EBDCFF", color: "#20142F", group: "updates", label: "Feedback" },
  wifi: { icon: Wifi, bg: "#CAE6FF", color: "#001E30", group: "updates", label: "Office Wi-Fi" },
};

const FILTERS = [["all", "All"], ["unread", "Unread"], ["you", "For you"], ["act", "To do"], ["updates", "Updates"]] as const;
type Filter = (typeof FILTERS)[number][0];
const FADE_MS = 2500;
const AVATAR = ["#FFD9E2", "#CAE6FF", "#CDEBD6", "#FFE08A", "#EBDCFF"];

const istDay = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
// Today, Yesterday, Earlier this week (since Monday), Earlier.
function dayGroup(iso: string, now: number) {
  const day = istDay(Date.parse(iso));
  const today = istDay(now);
  if (day === today) return "Today";
  if (day === istDay(now - 86_400_000)) return "Yesterday";
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  return day >= istDay(now - dow * 86_400_000) ? "Earlier this week" : "Earlier";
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

const sub = (n: N) => [n.body ? (n.kind === "kudos" ? `“${n.body}”` : n.body) : "", relativeTime(n.at)].filter(Boolean).join(" · ");

// What an answered row says in green, or null while it still waits for you.
function doneLine(n: N) {
  if (n.hi?.invite && n.hi.reply) return n.hi.reply === "yes" ? `You said yes. ${n.hi.from} can see it.` : "You said not today.";
  if (n.reply?.sent) return n.reply.kind === "wave" ? "You waved back." : `Thanks sent to ${n.reply.name}.`;
  if (n.tea && n.tea.going !== null) return n.tea.going ? `You're on the ${n.tea.at} list.` : "Skipping this round.";
  if (n.wifiReply?.answer) return n.wifiReply.answer === "still" ? "You said it's still slow." : "You said it's better now.";
  return null;
}

type Act = { label: string; run: () => void };
function useActs() {
  const key = queryKeys.notifications;
  const patch = (d: NotificationFeed | undefined, id: string, f: (n: N) => N) => (d ? { ...d, items: d.items.map((n) => (n.id === id ? f(n) : n)) } : d);

  const answerInvite = useHeldSend<{ n: N; reply: "yes" | "no" }, NotificationFeed>({
    feature: "notifications",
    key: (v) => `hi-reply:${v.n.hi!.id}`,
    request: (v) => ({ url: "/api/hi/reply", method: "POST", json: { id: v.n.hi!.id, reply: v.reply } }),
    message: (v) => (v.reply === "yes" ? `You said yes. ${v.n.hi!.from} can see it…` : "You said not today…"),
    queryKey: key,
    apply: (d, v) => patch(d, v.n.id, (n) => ({ ...n, hi: { ...n.hi!, reply: v.reply } })),
  });
  const sayHi = useHeldSend<{ n: N }, NotificationFeed>({
    feature: "notifications",
    key: (v) => `hi:${v.n.reply!.to}:${v.n.reply!.kind}`,
    request: (v) => ({ url: "/api/hi", method: "POST", json: { to: v.n.reply!.to, kind: v.n.reply!.kind } }),
    message: (v) => (v.n.reply!.kind === "wave" ? "You waved back…" : `Thanks sent to ${v.n.reply!.name}…`),
    queryKey: key,
    apply: (d, v) => patch(d, v.n.id, (n) => ({ ...n, reply: { ...n.reply!, sent: true } })),
  });
  const answerWifi = useHeldSend<{ n: N; answer: "still" | "better" }, NotificationFeed>({
    feature: "notifications",
    key: (v) => `wifi-reply:${v.n.wifiReply!.id}`,
    request: (v) => ({ url: "/api/wifi", method: "PATCH", json: { id: v.n.wifiReply!.id, reply: v.answer } }),
    message: (v) => (v.answer === "still" ? "Telling them it's still slow…" : "Telling them it's better now…"),
    queryKey: key,
    apply: (d, v) => patch(d, v.n.id, (n) => ({ ...n, wifiReply: { ...n.wifiReply!, answer: v.answer } })),
  });
  const tea = useInstantAction<{ id: string; round: "am" | "pm"; at: string; going: boolean | null; was: boolean | null }, NotificationFeed>({
    feature: "notifications",
    queryKey: key,
    request: (v) => ({ url: "/api/tea", method: "POST", json: { round: v.round, going: v.going } }),
    apply: (d, v) => patch(d, v.id, (n) => ({ ...n, tea: { ...n.tea!, going: v.going } })),
    reverse: (v) => ({ ...v, going: v.was, was: v.going }),
    message: (v) => (v.going ? `You're on the ${v.at} list.` : "Skipping this round."),
    also: [["tea"], ["snacks"]],
  });

  return (n: N, openWishes: () => void): Act[] => {
    if (doneLine(n)) return [];
    if (n.hi?.invite) return [{ label: "I'm in", run: () => answerInvite({ n, reply: "yes" }) }, { label: "Not today", run: () => answerInvite({ n, reply: "no" }) }];
    if (n.tea) {
      const t = { id: n.id, round: n.tea.round, at: n.tea.at, was: n.tea.going };
      return [{ label: "Yes, tea", run: () => tea({ ...t, going: true }) }, { label: "Skip", run: () => tea({ ...t, going: false }) }];
    }
    if (n.kind === "wish") return [{ label: `Read all ${n.wishes?.length ?? 0}`, run: openWishes }];
    if (n.reply) return [{ label: n.reply.kind === "wave" ? "Wave back" : "Say thanks", run: () => sayHi({ n }) }];
    if (n.wifiReply) return [{ label: "Still slow", run: () => answerWifi({ n, answer: "still" }) }, { label: "Better now", run: () => answerWifi({ n, answer: "better" }) }];
    return [];
  };
}

function Icon({ n, size = 40, dot }: { n: N; size?: number; dot?: boolean }) {
  const k = KIND[n.kind];
  const I = k.icon;
  return (
    <span aria-hidden="true" className="nt-ic" style={{ width: size, height: size, background: k.bg, color: k.color }}>
      <I size={size > 44 ? 24 : 20} />
      {dot && <span className="nt-dot" />}
    </span>
  );
}

function Acts({ acts, big }: { acts: Act[]; big?: boolean }) {
  if (!acts.length) return null;
  const stop = (e: MouseEvent, run: () => void) => { e.stopPropagation(); run(); };
  return (
    <span className="nt-acts">
      {acts.map((a, i) => (
        <button key={a.label} type="button" className={`nt-btn${i ? " nt-btn-out" : ""}${big ? " nt-btn-big" : ""}`} onClick={(e) => stop(e, a.run)}>{a.label}</button>
      ))}
    </span>
  );
}

function Wishes({ n }: { n: N }) {
  return (
    <>
      <div className="nt-wishes">
        {(n.wishes ?? []).map((w, i) => (
          <div key={i} className="nt-wish">
            <span aria-hidden="true" className="nt-ini" style={{ background: AVATAR[i % AVATAR.length] }}>{w.from.charAt(0).toUpperCase()}</span>
            <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}><b style={{ fontSize: 14 }}>{w.from}</b><span className="nt-wish-text">{w.text}</span></span>
          </div>
        ))}
      </div>
      <span className="nt-xs">Only you can see these. They aren&apos;t on the Feed.</span>
    </>
  );
}

function Pane({ n, acts, day }: { n: N | null; acts: Act[]; day: string }) {
  if (!n) return (
    <div className="nt-card nt-pick">
      <span aria-hidden="true" style={{ fontSize: 30 }}>🔔</span><b>Pick a notification</b><span className="nt-xs">Its details and actions open here.</span>
    </div>
  );
  const k = KIND[n.kind];
  const done = doneLine(n);
  return (
    <div key={n.id} className="nt-card nt-detail">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Icon n={n} size={52} />
        <span style={{ flex: 1, minWidth: 0 }}><span className="nt-xs" style={{ fontWeight: 700 }}>{k.label} · {day}</span><b className="nt-detail-title">{n.title}</b></span>
      </div>
      {(n.detail || n.body) && <p className="nt-detail-body">{n.detail ?? n.body}</p>}
      {n.wishes && <Wishes n={n} />}
      {n.facts && n.facts.length > 0 && (
        <dl className="nt-facts">
          {n.facts.map((f) => <div key={f.k}><dt>{f.k}</dt><dd>{f.v}</dd></div>)}
        </dl>
      )}
      {n.kind !== "wish" && <Acts acts={acts} big />}
      {done && <span className="nt-done-box">✓ {done}</span>}
      {n.go && <Link href={n.href} className={`nt-btn nt-btn-big nt-go${acts.length || done ? " nt-btn-tonal" : ""}`}>{n.go} ›</Link>}
      {n.kind === "grievance" && <span className="nt-xs">Speak up replies show only on the device you sent from, and never as a push notification.</span>}
    </div>
  );
}

export function NotificationsPage() {
  const feed = useNotifications();
  const markRead = useMarkNotificationsRead();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const wide = useWide();
  const actsFor = useActs();
  const filter = (FILTERS.find(([k]) => k === params.get("filter"))?.[0] ?? "all") as Filter;
  const setFilter = (f: Filter) => router.replace(f === "all" ? pathname : `${pathname}?filter=${f}`, { scroll: false });

  // What was new when the page opened: kept from the first load (before marking read), then faded.
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [faded, setFaded] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (!feed.data || started.current) return;
    started.current = true;
    setSeenAt(feed.data.lastSeen ?? "");
    if (feed.data.unread > 0) markRead.mutate();
  }, [feed.data, markRead]);
  // Its own effect: marking read changes feed.data, which mustn't cancel the fade.
  useEffect(() => {
    if (seenAt === null) return;
    const t = setTimeout(() => setFaded(true), FADE_MS);
    return () => clearTimeout(t);
  }, [seenAt]);

  const [sel, setSel] = useState<string | null>(null);
  const [wishesOf, setWishesOf] = useState<N | null>(null);
  const now = Date.now();
  const items = useMemo(() => feed.data?.items ?? [], [feed.data]);
  const isNew = (n: N) => !faded && seenAt !== null && n.at > seenAt;
  const newCount = items.filter(isNew).length;
  const shown = items.filter((n) => filter === "all" || (filter === "unread" ? isNew(n) : KIND[n.kind].group === filter));
  const days = ["Today", "Yesterday", "Earlier this week", "Earlier"].map((d) => [d, shown.filter((n) => dayGroup(n.at, now) === d)] as const).filter(([, list]) => list.length);
  const flat = days.flatMap(([, list]) => list);
  const picked = wide ? (flat.find((n) => n.id === sel) ?? flat[0] ?? null) : null;

  // j / k to move, Enter to open (desktop).
  const keys = useRef({ flat, picked });
  keys.current = { flat, picked };
  useEffect(() => {
    if (!wide) return;
    const on = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && (t.closest("input, textarea, select, [contenteditable]") || t.closest("[role=dialog]")))) return;
      const { flat: list, picked: cur } = keys.current;
      const i = cur ? list.findIndex((n) => n.id === cur.id) : -1;
      if (e.key === "j" || e.key === "k") {
        const next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === "j" ? 1 : -1)))];
        if (next) { e.preventDefault(); setSel(next.id); document.getElementById(`nt-${next.id}`)?.scrollIntoView({ block: "nearest" }); }
      } else if (e.key === "Enter" && cur?.go && !(t && t.closest("button, a"))) {
        e.preventDefault(); router.push(cur.href);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [wide, router]);

  const row = (n: N, first: boolean) => {
    const fresh = isNew(n);
    const done = doneLine(n);
    const acts = actsFor(n, () => (wide ? setSel(n.id) : setWishesOf(n)));
    // A Wi-Fi follow-up you've answered still opens Office Wi-Fi, as it did before it could be answered.
    const link = !acts.length && (!done || !!n.wifiReply) && n.kind !== "wish" && !!n.go;
    const on = picked?.id === n.id;
    const body = (
      <>
        <Icon n={n} dot={fresh} />
        <span className="nt-main">
          <span style={{ display: "flex", flexDirection: "column" }}><span className="nt-title" style={{ fontWeight: fresh ? 800 : 500 }}>{n.title}</span><span className="nt-xs">{sub(n)}</span></span>
          <Acts acts={acts} />
          {done && <span className="nt-done">{done}</span>}
        </span>
        {link && <ChevronRight size={18} aria-hidden="true" className="nt-chev" />}
      </>
    );
    const cls = `nt-row${first ? "" : " nt-sep"}${fresh ? " nt-new" : ""}${on ? " nt-on" : ""}`;
    if (wide) {
      const pick = () => setSel(n.id);
      const key = (e: KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === " " || e.key === "Enter")) { e.preventDefault(); if (e.key === "Enter" && on && n.go) router.push(n.href); else pick(); } };
      return <div key={n.id} id={`nt-${n.id}`} role="button" tabIndex={0} aria-pressed={on} aria-label={n.title} className={cls} onClick={pick} onKeyDown={key}>{body}</div>;
    }
    if (link) return <Link key={n.id} href={n.href} className={cls}>{body}</Link>;
    return <div key={n.id} className={cls}>{body}</div>;
  };

  const header = (
    <header className="nt-head">
      <Link href="/" className="m3-btn m3-btn-text nt-back" aria-label="Back to home"><ArrowLeft size={22} aria-hidden="true" /></Link>
      <h1 className="nt-h1">Notifications</h1>
      <span className="nt-count" style={{ color: newCount ? "#006493" : "var(--m3-on-surface-variant)" }}>{newCount ? `${newCount} new` : "All read"}</span>
    </header>
  );
  const chips = (
    <div className="nt-chips-row">
      <div role="group" aria-label="Show" className="nt-chips">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={filter === k} className="nt-chip" onClick={() => setFilter(k)}>{label}{k === "unread" && newCount ? ` ${newCount}` : ""}</button>
        ))}
      </div>
      {wide && <span className="nt-xs nt-hint">j / k to move · Enter to open</span>}
    </div>
  );

  const list = !feed.data ? <QueryState error={feed.error} onRetry={() => feed.refetch()} what="notifications" /> : shown.length === 0 ? (
    <div className="nt-card nt-empty">
      <span aria-hidden="true" style={{ fontSize: 30 }}>✨</span><b>You&apos;re all caught up</b>
      <span className="nt-xs">{filter === "unread" ? "Everything here has been seen." : filter === "all" ? "Nothing for you right now." : "Nothing in this filter."}</span>
    </div>
  ) : days.map(([d, list]) => (
    <section key={d} aria-label={d} className="nt-day">
      <h2 className="nt-dayhead">{d.toUpperCase()}</h2>
      <div className="nt-card nt-list">{list.map((n, i) => row(n, i === 0))}</div>
    </section>
  ));

  return (
    <div className="m3 m3-page nt-page">
      {wide ? (
        <div className="nt-grid">
          <div className="nt-col">{header}{chips}{list}</div>
          <aside className="nt-pane" aria-label="Notification">
            {flat.length > 0 && <Pane n={picked} acts={picked ? actsFor(picked, () => {}) : []} day={picked ? dayGroup(picked.at, now) : ""} />}
          </aside>
        </div>
      ) : (
        <>
          {header}{chips}{list}
          <Sheet open={!!wishesOf} onClose={() => setWishesOf(null)} label={wishesOf?.title ?? "Wishes"}>
            {wishesOf && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <b style={{ fontSize: 20, lineHeight: "26px" }}>{wishesOf.title}</b>
                  <span className="nt-xs">{dayGroup(wishesOf.at, now)} · {wishesOf.wishes?.length ?? 0} {wishesOf.wishes?.length === 1 ? "person" : "people"}</span>
                </div>
                <Wishes n={wishesOf} />
                <button type="button" className="nt-btn nt-btn-big" onClick={() => setWishesOf(null)}>Done</button>
              </div>
            )}
          </Sheet>
        </>
      )}
    </div>
  );
}
