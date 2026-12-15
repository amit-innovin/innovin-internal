"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Footprints, Search, X } from "lucide-react";
import { celebrate } from "@/components/m3/celebrate";
import { useAddSteps } from "@/components/steps/add-steps";
import { GOAL, Rolling, fmt, leagueRank } from "@/components/steps/ring";
import { BROWSE_ENTRIES, search } from "@/lib/browse-search";
import { paceVerdict, plannedCount } from "@/lib/pace";
import { isUnread, useClaims, useDays, useDevices, useDirectory, useNotifications, useSteps, useWifiReports } from "@/lib/queries";
import { BrowseIcon, type IconName } from "./icons";

// Browse: everything without a tab of its own, each with a live line, and a search over all of it.

type Tile = { href: string; title: string; icon: IconName; bg: string; line: string; badge?: number; live?: boolean; card?: string; fg?: string; dark?: boolean };

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const clock = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date(iso));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function names(list: string[]) {
  if (list.length === 1) return `${list[0]} is in today`;
  if (list.length === 2) return `${list[0]} and ${list[1]} are in today`;
  return `${list[0]}, ${list[1]} and others are in today`;
}

// Each line loads on its own; until it does (or when there's nothing to say) the tile says what the page is for.
function useAroundTiles(): Tile[] {
  const dir = useDirectory();
  const notes = useNotifications();
  const claims = useClaims();
  const devices = useDevices();
  const wifi = useWifiReports();
  const days = useDays();

  const inToday = (dir.data?.people ?? []).filter((p) => !p.me && p.today === "office").map((p) => p.name.split(/\s+/)[0]!);
  const unread = (notes.data?.items ?? []).filter((n) => n.kind !== "grievance" && isUnread(n, notes.data!.lastSeen));
  const claim = claims.data?.claims[0];
  const toAccept = devices.data?.company.find((d) => d.me.mustAccept);
  const mine = devices.data?.company.find((d) => d.me.holder || d.me.owner) ?? devices.data?.personal[0];
  const report = wifi.data?.[0];
  const v = days.data;
  const pace = v && v.summary.target ? paceVerdict({ done: v.summary.done, planned: plannedCount(v), target: v.summary.target, month: v.month }) : null;

  return [
    { href: "/people", title: "People", icon: "people", bg: "#CAE6FF", line: inToday.length ? names(inToday) : "Who's in, remote or on leave today", live: inToday.length > 0 },
    { href: "/notifications", title: "Notifications", icon: "notifications", bg: "#EBDCFF", line: unread.length ? `${unread[0]!.title}${unread.length > 1 ? ` · ${unread.length - 1} more` : ""}` : "You're all caught up", badge: unread.length || undefined },
    { href: "/claims", title: "Reimbursements", icon: "claims", bg: "#CDEBD6", line: claim ? `${rupees(claim.amountPaise)} · ${cap(claim.status)}` : "Claim back what you spent for work" },
    toAccept
      ? { href: "/devices", title: "Devices", icon: "devices", bg: "#FFDDB0", card: "#FFF7EC", fg: "#4A2800", line: `${toAccept.name} is waiting for you to accept`, badge: 1 }
      : { href: "/devices", title: "Devices", icon: "devices", bg: "#FFDDB0", line: mine ? `Your ${mine.name}` : "Company devices and who has them" },
    { href: "/wifi", title: "Office Wi-Fi", icon: "wifi", bg: "#CAE6FF", line: report ? `${report.downMbps !== null ? `${Math.round(report.downMbps)} Mbps at ` : ""}${clock(report.createdAt)} · ${report.quality === "good" ? "Good" : "Slow"}` : "Run a speed check or report slow Wi-Fi" },
    { href: "/days", title: "Days & leave", icon: "days", bg: "#EBDCFF", line: v && pace ? `${v.summary.done} of ${v.summary.target} office days · ${pace.short}` : "Plan office days and apply for leave" },
  ];
}

function TileLink({ t, first }: { t: Tile; first: boolean }) {
  return (
    <Link href={t.href} className={`br-tile${t.dark ? " br-dark" : ""}${first ? " br-first" : ""}`} style={t.card ? { background: t.card, color: t.fg } : undefined}>
      <span className="br-tiletop">
        <BrowseIcon name={t.icon} bg={t.dark ? "#3A374A" : t.bg} fg={t.dark ? "#fff" : t.fg} />
        {t.badge ? <span className="br-badge" style={t.dark ? { background: "#8CCEFF", color: "#001E30" } : t.card ? { background: "#B3541E" } : undefined} aria-label={`${t.badge} new`}>{t.badge}</span>
          : t.live ? <span className="br-live" aria-hidden="true" /> : null}
      </span>
      <span className="br-tiletitle">{t.title}</span>
      <span className="br-tileline">{t.line}</span>
      <span className="br-open" aria-hidden="true">Open ›</span>
    </Link>
  );
}

function StepsCard({ first }: { first: boolean }) {
  const steps = useSteps();
  const add = useAddSteps();
  const d = steps.data;
  const today = d?.me?.today?.steps ?? 0;
  const bits = [d?.me?.streak ? `🔥 ${d.me.streak}-day streak` : null, d && leagueRank(d) ? `#${leagueRank(d)} in the league` : null].filter(Boolean);
  return (
    <div className={`br-steps${first ? " br-first" : ""}`}>
      <Link href="/steps" className="br-stepslink">
        <span className="br-ring" aria-hidden="true" style={{ background: `conic-gradient(#2E7D4F ${Math.min(100, (100 * today) / GOAL)}%, #E3EFE6 0)` }}><span><Footprints size={24} /></span></span>
        <span className="br-stepstext">
          <span className="br-tiletitle">10K steps</span>
          <span className="br-stepsnum" aria-label={`${fmt(today)} steps today`}><Rolling value={fmt(today)} /> <span className="br-tileline">today</span></span>
          <span className="br-tileline">{bits.length ? bits.join(" · ") : "Your steps, your week and the league"}</span>
        </span>
      </Link>
      {d?.me && (
        <button type="button" className="br-plus" aria-label="Add 1,000 steps today" onClick={() => {
          add({ date: d.today, today: d.today, add: 1000, prev: today });
          if (today < GOAL && today + 1000 >= GOAL) celebrate();
        }}>+1,000</button>
      )}
    </div>
  );
}

function Row({ href, title, icon, first }: { href: string; title: string; icon: IconName; first: boolean }) {
  return (
    <Link href={href} className={`br-row${first ? " br-first" : ""}`}>
      <BrowseIcon name={icon} bg="#ECEEF3" />
      <span className="br-rowtitle">{title}</span>
      <ChevronRight size={20} aria-hidden="true" />
    </Link>
  );
}

export function BrowsePage({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const around = useAroundTiles();
  const notes = useNotifications();

  const entries = BROWSE_ENTRIES.filter((e) => isAdmin || e.href !== "/admin");
  const hits = search(q, entries);
  const shown = (href: string) => hits.includes(href);
  const first = q.trim() ? hits[0] : undefined;

  // "/" jumps to the search from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const replies = (notes.data?.items ?? []).filter((n) => n.kind === "grievance" && isUnread(n, notes.data!.lastSeen)).length;
  const say: Tile[] = [
    { href: "/feedback", title: "Feedback", icon: "feedback", bg: "#CDEBD6", card: "#F2FAF4", line: "What should we fix or try? Everyone sees it." },
    { href: "/grievances", title: "Speak up", icon: "speak", bg: "#3A374A", dark: true, line: "Only admins read it, never knowing it's you", badge: replies || undefined },
  ];
  const you: { href: string; title: string; icon: IconName }[] = [
    { href: "/account", title: "Account & settings", icon: "account" },
    { href: "/help", title: "How inhouse works", icon: "help" },
    ...(isAdmin ? [{ href: "/admin", title: "Admin app", icon: "admin" as const }] : []),
  ];

  const aroundShown = around.filter((t) => shown(t.href));
  const sayShown = say.filter((t) => shown(t.href));
  const youShown = you.filter((t) => shown(t.href));
  const section = (title: string, body: ReactNode, show: boolean) => show && (
    <section aria-label={title} className="br-sec"><h2 className="br-h2">{title}</h2>{body}</section>
  );

  return (
    <div className="m3 m3-page m3-stack br-page">
      <header className="br-head">
        <div>
          <span className="br-eyebrow">Everything in inhouse</span>
          <h1 className="td-h1">Browse</h1>
        </div>
        <div className="br-search">
          <Search size={20} aria-hidden="true" />
          <input ref={input} type="search" aria-label="Find a page or setting" placeholder="Find a page or setting" value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && first) { e.preventDefault(); router.push(first); }
              if (e.key === "Escape") setQ("");
            }} />
          {q ? <button type="button" className="br-clear" aria-label="Clear search" onClick={() => { setQ(""); input.current?.focus(); }}><X size={18} aria-hidden="true" /></button>
            : <kbd className="br-kbd st-desk" aria-hidden="true">/</kbd>}
        </div>
      </header>

      {hits.length === 0 && <p className="br-empty">Nothing called &ldquo;{q.trim()}&rdquo;. Try &ldquo;leave&rdquo;, &ldquo;wifi&rdquo; or &ldquo;bill&rdquo;.</p>}

      {section("Around the office", <div className="br-tiles">{aroundShown.map((t) => <TileLink key={t.href} t={t} first={t.href === first} />)}</div>, aroundShown.length > 0)}

      {(shown("/steps") || sayShown.length > 0) && (
        <div className="br-mid">
          {shown("/steps") && <StepsCard first={first === "/steps"} />}
          {section("Have your say", <>
            <div className="br-tiles br-two">{sayShown.map((t) => <TileLink key={t.href} t={t} first={t.href === first} />)}</div>
            <p className="br-note">{replies ? "An admin replied to something you sent from this browser." : "Speak up shows a badge when an admin replies to something you sent; only this browser knows it was yours."}</p>
          </>, sayShown.length > 0)}
        </div>
      )}

      {section("You", <div className="br-rows">{youShown.map((r) => <Row key={r.href} {...r} first={r.href === first} />)}</div>, youShown.length > 0)}

      <p className="br-foot st-desk">Press / to search · Enter opens the first match</p>
    </div>
  );
}
