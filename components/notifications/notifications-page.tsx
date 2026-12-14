"use client";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/m3/sheet";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { readError, send } from "@/lib/fetcher";
import { ArrowLeft, BellRing, Cake, CalendarCheck, ChevronRight, CalendarDays, Coffee, Hand, Heart, Lightbulb, Megaphone, MessageSquare, Receipt, Smartphone, type LucideIcon } from "lucide-react";
import { QueryState } from "@/components/m3";
import { relativeTime } from "@/lib/format";
import type { Notification } from "@/lib/notifications";
import { useMarkNotificationsRead, useNotifications } from "@/lib/queries";

const KIND: Record<Notification["kind"], { icon: LucideIcon; bg: string; color: string }> = {
  checkin: { icon: BellRing, bg: "#FFF3CC", color: "#5C4300" },
  tea: { icon: Coffee, bg: "#EBDCFF", color: "#20142F" },
  hi: { icon: Hand, bg: "#FFE08A", color: "#3D2E00" },
  kudos: { icon: Heart, bg: "#FFD9E2", color: "#5C1130" },
  event: { icon: CalendarDays, bg: "#D3E5F5", color: "#0C1D29" },
  away: { icon: CalendarCheck, bg: "#CDEBD6", color: "#0B3D1F" },
  announcement: { icon: Megaphone, bg: "#CAE6FF", color: "#001E30" },
  grievance: { icon: MessageSquare, bg: "#DFE3E8", color: "#181C20" },
  device: { icon: Smartphone, bg: "#CAE6FF", color: "#001E30" },
  claim: { icon: Receipt, bg: "#CDEBD6", color: "#0B3D1F" },
  fix: { icon: CalendarCheck, bg: "#CDEBD6", color: "#0B3D1F" },
  wish: { icon: Cake, bg: "#FFE08A", color: "#3D2E00" },
  feedback: { icon: Lightbulb, bg: "#CAE6FF", color: "#001E30" },
};

// Birthday or anniversary wishes for you, one row a day: tap to read every message.
// They're private to you, so they're read here, not on the Feed.
function WishRow({ n }: { n: Notification }) {
  const [open, setOpen] = useState(false);
  const k = KIND.wish;
  const Icon = k.icon;
  return (
    <>
      <button type="button" className="m3-row" onClick={() => setOpen(true)} style={{ width: "100%", textAlign: "left", background: "none", border: 0, font: "inherit", color: "inherit", cursor: "pointer" }}>
        <span aria-hidden="true" style={{ flex: "none", width: 40, height: 40, borderRadius: 20, background: k.bg, color: k.color, display: "grid", placeItems: "center" }}><Icon size={20} /></span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <span style={{ overflowWrap: "anywhere" }}>{n.title}</span>
          <span className="m3-small">{[n.body, relativeTime(n.at)].filter(Boolean).join(" · ")}</span>
        </span>
        <ChevronRight size={20} aria-hidden="true" style={{ flex: "none" }} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Your wishes">
        <h2 className="m3-h2" style={{ margin: "0 0 12px" }}>{n.title}</h2>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {(n.wishes ?? []).map((w, i) => (
            <li key={i} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontWeight: 500 }}>{w.from}</span>
              <span className="m3-body" style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{w.text}</span>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

// A Say hi invite you received, answered right here: "I'm in" or "Not today", once.
function InviteRow({ n }: { n: Notification }) {
  const client = useQueryClient();
  const answer = useMutation({
    mutationFn: async (reply: "yes" | "no") => {
      const res = await send("/api/hi/reply", { method: "POST", json: { id: n.hi!.id, reply } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
    onError: (e) => toast.error(e.message),
  });
  const k = KIND.hi;
  const Icon = k.icon;
  const sub = n.hi!.reply === "yes" ? `You said yes. ${n.hi!.from} can see it.` : n.hi!.reply === "no" ? "You said not today." : relativeTime(n.at);
  return (
    <div className="m3-row" style={{ alignItems: "flex-start" }}>
      <span aria-hidden="true" style={{ flex: "none", width: 40, height: 40, borderRadius: 20, background: k.bg, color: k.color, display: "grid", placeItems: "center" }}><Icon size={20} /></span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <span>{n.title}</span>
        <span className="m3-small">{sub}</span>
        {!n.hi!.reply && (
          <span style={{ display: "flex", gap: 8 }}>
            <button type="button" className="m3-btn m3-btn-filled" style={{ height: 36, padding: "0 16px" }} disabled={answer.isPending} onClick={() => answer.mutate("yes")}>I&apos;m in</button>
            <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 36, padding: "0 16px" }} disabled={answer.isPending} onClick={() => answer.mutate("no")}>Not today</button>
          </span>
        )}
      </span>
    </div>
  );
}

// Notifications from the Material 3 prototype: plain, and only about things that involve you.
// Opening the page marks them read.
export function NotificationsPage() {
  const feed = useNotifications();
  const markRead = useMarkNotificationsRead();
  const marked = useRef(false);
  useEffect(() => {
    if (feed.data && feed.data.unread > 0 && !marked.current) { marked.current = true; markRead.mutate(); }
  }, [feed.data, markRead]);

  return (
    <div className="m3 m3-page m3-stack">
      <header style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0" }}>
        <Link href="/" className="m3-btn m3-btn-text m3-back" aria-label="Back to home" style={{ width: 44, padding: 0 }}><ArrowLeft size={22} aria-hidden="true" /></Link>
        <h1 className="m3-h1" style={{ fontSize: 28, lineHeight: "36px" }}>Notifications</h1>
      </header>
      {!feed.data ? <QueryState error={feed.error} onRetry={() => feed.refetch()} what="notifications" /> : feed.data.items.length === 0 ? (
        <p className="m3-body" style={{ margin: "0 4px" }}>Nothing new. You&apos;re all caught up.</p>
      ) : (
        <div className="m3-card" style={{ padding: 0, overflow: "hidden" }}>
          {feed.data.items.map((n) => {
            const k = KIND[n.kind];
            const Icon = k.icon;
            return (
              n.hi?.invite ? <InviteRow key={n.id} n={n} /> :
              n.kind === "wish" ? <WishRow key={n.id} n={n} /> :
              <Link key={n.id} href={n.href} className="m3-row">
                <span aria-hidden="true" style={{ flex: "none", width: 40, height: 40, borderRadius: 20, background: k.bg, color: k.color, display: "grid", placeItems: "center" }}><Icon size={20} /></span>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <span style={{ overflowWrap: "anywhere" }}>{n.title}</span>
                  <span className="m3-small">{[n.body, relativeTime(n.at)].filter(Boolean).join(" · ")}</span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
