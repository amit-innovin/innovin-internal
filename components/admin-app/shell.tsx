"use client";
// The admin app shell mirrors the Member App shell (docs/design/m3/M3Today & M3AdminApp):
// centered floating top pill tabs on web (no sidebar), and a Material 3 bottom bar on mobile
// with More (Office, Wi-Fi reports, Leaves & balances, Open member app, Sign out).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Building2, CalendarDays, Ellipsis, ExternalLink, History, LogOut, Megaphone, Palmtree, Receipt, Search, ShieldCheck, Smartphone, Users, Wifi, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/m3";
import type { Pic } from "@/lib/picture-choices";
import { InhouseMark } from "@/components/m3/icons";
import { Sheet } from "@/components/m3/sheet";
import { readError, send } from "@/lib/fetcher";
import { clearSpeakUpDraft } from "@/lib/speak-up";
import { shortcutLabel } from "@/lib/palette";
import { useAdminClaims, useAllAway, useAllGrievances, useReported, useReviewCounts, useWifiReports } from "@/lib/queries";
import { CommandK } from "./command-k";
import { MeContext } from "./ui";

type Page = { id: string; label: string; tabLabel?: string; href: string; icon: LucideIcon; sub?: string };
export const ADMIN_PAGES: Page[] = [
  { id: "today", label: "Today", href: "/admin", icon: CalendarDays },
  { id: "people", label: "People", href: "/admin/people", icon: Users },
  { id: "speak", label: "Speak up", href: "/admin/speak-up", icon: ShieldCheck },
  { id: "publish", label: "Publish", href: "/admin/publish", icon: Megaphone },
  { id: "office", label: "Office", href: "/admin/office", icon: Building2, sub: "Closed days, tea and snack times, snack shelf" },
  { id: "wifi", label: "Wi-Fi reports", tabLabel: "Wi-Fi", href: "/admin/wifi", icon: Wifi, sub: "Wi-Fi reports to acknowledge and fix" },
  { id: "claims", label: "Claims", href: "/admin/claims", icon: Receipt, sub: "Reimbursements to approve and pay" },
  { id: "devices", label: "Devices", href: "/admin/devices", icon: Smartphone, sub: "Company devices, owners, who has them; personal devices" },
];
const BAR = ["today", "people", "speak", "publish"];
const MORE = ["office", "wifi", "claims", "devices"];

const activePage = (pathname: string) =>
  pathname === "/admin" ? "today" : ADMIN_PAGES.find((p) => p.href !== "/admin" && (pathname === p.href || pathname.startsWith(`${p.href}/`)))?.id ?? null;

async function signOut() {
  const res = await send("/api/auth/logout", { method: "POST" });
  if (!res.ok) return toast.error(await readError(res));
  clearSpeakUpDraft();
  window.location.assign("/");
}

const ShellActorContext = createContext<{ name: string; email: string; pic: Pic | null }>({ name: "", email: "", pic: null });
export const useAdminActor = () => useContext(ShellActorContext);
// Opens the ⌘K palette (board: AdminCommandK) from anywhere in the admin app, e.g. the phone 🔍.
const PaletteContext = createContext<() => void>(() => {});
export const useOpenPalette = () => useContext(PaletteContext);

// Matches Member App's AccountButton in top bar & mobile page headers.
export function AdminAccountMenu({ name, email, pic = null, size = 40 }: { name: string; email: string; pic?: Pic | null; size?: number }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={box} style={{ position: "relative" }}>
      <button type="button" className="m3-avatar-btn" aria-haspopup="menu" aria-expanded={open} aria-label="Admin account menu" onClick={() => setOpen((o) => !o)}>
        <Avatar name={name} pic={pic} size={size} />
      </button>
      {open && (
        <div className="m3-menu m3-menu-down" role="menu" aria-label="Account" style={{ right: 0 }}>
          <span className="m3-menu-name">
            <span style={{ display: "block" }}>{name}</span>
            <span className="m3-small" style={{ fontWeight: 500 }}>{email}</span>
          </span>
          <Link href="/admin/audit" role="menuitem" className="m3-menuitem"><History size={18} strokeWidth={1.9} aria-hidden="true" />Audit log</Link>
          <a href="/" role="menuitem" className="m3-menuitem"><ExternalLink size={18} strokeWidth={1.9} aria-hidden="true" />Member app</a>
          <button type="button" role="menuitem" className="m3-menuitem" style={{ color: "var(--m3-error)" }} onClick={signOut}><LogOut size={18} strokeWidth={1.9} aria-hidden="true" />Sign out</button>
        </div>
      )}
    </div>
  );
}

export function AdminShell({ name, email, pic = null, children }: { name: string; email: string; pic?: Pic | null; children: ReactNode }) {
  const pathname = usePathname();
  const active = activePage(pathname);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  // ⌘K on Apple, Ctrl K elsewhere; the palette mounts only while open, so its data loads on first use.
  const [palette, setPalette] = useState(false);
  const [keys, setKeys] = useState("Ctrl K");
  useEffect(() => {
    setKeys(shortcutLabel(navigator.platform));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const openPalette = useCallback(() => setPalette(true), []);

  const grievances = useAllGrievances();
  const reported = useReported();
  const away = useAllAway();
  const speakWaiting = (grievances.data?.filter((g) => g.status !== "resolved").length ?? 0) + (reported.data?.length ?? 0);
  // People: in-app leave waiting approval plus members' requests to fix a day (board: AdminReview).
  const fixes = useReviewCounts();
  const pendingLeaves = away.data?.filter((a) => a.type === "leave" && a.status === "pending").length ?? 0;
  const peopleWaiting = pendingLeaves + (fixes.data?.fixes ?? 0);
  const wifi = useWifiReports();
  const wifiNew = wifi.data?.filter((w) => w.status === "new").length ?? 0;
  // Claims to decide: your own are another admin's, so they never count here.
  const claims = useAdminClaims();
  const claimsToReview = claims.data?.filter((c) => c.status === "submitted" && c.email.toLowerCase() !== email.toLowerCase()).length ?? 0;
  const moreNew = wifiNew + claimsToReview;
  const badge = (id: string) => (id === "speak" ? speakWaiting : id === "people" ? peopleWaiting : id === "wifi" ? wifiNew : id === "claims" ? claimsToReview : 0);
  const labelWithBadge = (id: string, text: string) => (badge(id) > 0 ? `${text}, ${badge(id)} pending` : text);

  return (
    <MeContext.Provider value={email}>
      <ShellActorContext.Provider value={{ name, email, pic }}>
       <PaletteContext.Provider value={openPalette}>
        <div className="m3 m3-app m3a">
            <header className="m3-top">
              <Link href="/admin" className="m3-wordmark" aria-label="inhouse admin, Today">
                <InhouseMark size={28} />
                <span>inhouse</span>
                <span className="m3a-role-pill">Admin</span>
              </Link>
              <nav className="m3-toptabs m3a-toptabs" aria-label="Admin">
                {ADMIN_PAGES.map((p) => {
                  const Icon = p.icon;
                  const b = badge(p.id);
                  return (
                    <Link key={p.id} href={p.href} className="m3-toptab" aria-label={labelWithBadge(p.id, p.label)} aria-current={active === p.id ? "page" : undefined}>
                      <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
                      <span>{p.tabLabel ?? p.label}</span>
                      {b > 0 && <span className="m3-subbadge" aria-hidden="true">{b}</span>}
                    </Link>
                  );
                })}
              </nav>
              <div className="m3-top-end">
                <button type="button" className="ck-open" onClick={openPalette} aria-label="Jump to" title="Jump to" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
                  <Search size={16} strokeWidth={1.9} aria-hidden="true" /><span>Jump to…</span><kbd>{keys}</kbd>
                </button>
                <a href="/" className="m3-btn m3-btn-outlined m3a-member-btn" aria-label="Member app" title="Member app" style={{ height: 38, padding: "0 14px", fontSize: 13 }}>
                  <ExternalLink size={16} strokeWidth={1.9} aria-hidden="true" /><span className="m3a-member-label">Member app</span>
                </a>
                <AdminAccountMenu name={name} email={email} pic={pic} />
              </div>
            </header>

            <main className="m3a-content">{children}</main>

            <nav className="m3 m3-bottom" aria-label="Admin" style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}>
              {ADMIN_PAGES.filter((p) => BAR.includes(p.id)).map((p) => {
                const Icon = p.icon;
                const b = badge(p.id);
                return (
                  <Link key={p.id} href={p.href} className="m3-tab" aria-label={b > 0 ? labelWithBadge(p.id, p.label) : undefined} aria-current={active === p.id ? "page" : undefined}>
                    <span className="m3-ind" style={{ position: "relative" }}>
                      <Icon size={23} strokeWidth={1.9} aria-hidden="true" />
                      {b > 0 && <span className="m3-dot-badge" aria-hidden="true" style={{ top: -2, right: 8 }}>{b > 9 ? "9+" : b}</span>}
                    </span>
                    {p.label}
                  </Link>
                );
              })}
              <button type="button" className="m3-tab" aria-haspopup="dialog" aria-expanded={more} aria-current={active && MORE.includes(active) ? "page" : undefined} onClick={() => setMore(true)}
                aria-label={moreNew > 0 ? `More, ${[wifiNew && `${wifiNew} new Wi-Fi ${wifiNew === 1 ? "report" : "reports"}`, claimsToReview && `${claimsToReview} ${claimsToReview === 1 ? "claim" : "claims"} to review`].filter(Boolean).join(", ")}` : undefined}
                style={{ border: 0, background: "transparent", padding: 0, cursor: "pointer", fontFamily: "inherit" }}>
                <span className="m3-ind" style={{ position: "relative" }}><Ellipsis size={23} strokeWidth={1.9} aria-hidden="true" />{moreNew > 0 && <span className="m3-dot-badge" aria-hidden="true" style={{ top: -2, right: 8 }}>{moreNew > 9 ? "9+" : moreNew}</span>}</span>
                More
              </button>
            </nav>

            <Sheet open={more} onClose={() => setMore(false)} label="More">
              <h2 className="m3-title" style={{ padding: "0 4px" }}>Admin tools</h2>
              <div style={{ display: "flex", flexDirection: "column", margin: "0 -20px" }}>
                {ADMIN_PAGES.filter((p) => MORE.includes(p.id)).map((p) => (
                  <Link key={p.id} href={p.href} className="m3a-li" style={{ padding: "8px 24px" }} aria-current={active === p.id ? "page" : undefined} onClick={() => setMore(false)}>
                    <span className="m3-icon m3-tone-neutral" aria-hidden="true"><p.icon size={20} strokeWidth={1.9} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontWeight: 600 }}>{p.label}</span><span className="m3-small">{p.sub}</span></span>
                    {badge(p.id) > 0 && <span className="m3-subbadge" aria-label={`${badge(p.id)} new`}>{badge(p.id)}</span>}
                  </Link>
                ))}
                <Link href="/admin/people?tab=leaves" className="m3a-li" style={{ padding: "8px 24px" }} onClick={() => setMore(false)}>
                  <span className="m3-icon m3-tone-tertiary" aria-hidden="true"><Palmtree size={20} strokeWidth={1.9} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontWeight: 600 }}>Leaves &amp; balances</span><span className="m3-small">Balances, Zoho snapshots, pending requests</span></span>
                  {pendingLeaves > 0 && <span className="m3-subbadge" aria-hidden="true">{pendingLeaves}</span>}
                </Link>
                <div style={{ height: 1, background: "#DFE3E8", margin: "8px 24px" }} />
                <a href="/" className="m3a-li" style={{ padding: "8px 24px", color: "var(--m3-primary)", fontWeight: 600 }}>
                  <span className="m3-icon m3-tone-secondary" aria-hidden="true"><ExternalLink size={20} strokeWidth={1.9} /></span>
                  <span style={{ flex: 1 }}>Open the member app</span>
                </a>
                <button type="button" className="m3a-li" style={{ padding: "8px 24px", color: "var(--m3-error)", fontWeight: 600 }} onClick={signOut}>
                  <span className="m3-icon" aria-hidden="true" style={{ background: "#FFDAD6", color: "#410002" }}><LogOut size={20} strokeWidth={1.9} /></span>
                  <span style={{ flex: 1 }}>Sign out</span>
                </button>
              </div>
            </Sheet>
            {palette && <CommandK onClose={() => setPalette(false)} />}
        </div>
       </PaletteContext.Provider>
      </ShellActorContext.Provider>
    </MeContext.Provider>
  );
}
