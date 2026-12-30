"use client";
import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/m3";
import type { FeedPost } from "@/lib/feed";
import type { Pic } from "@/lib/picture-choices";
import { readError, send } from "@/lib/fetcher";
import { useReact } from "@/lib/queries";
import { useFeedRsvp, useFeedVote } from "./actions";

// One Feed card (design: FeedPhone / FeedDesktop): kind pill, who and when, title, body, one action.
// Counts only where they drive an action: poll results after you vote, and how many are going to an
// event (owner decision, 10 Dec: who's going is public).

export const KIND: Record<FeedPost["type"], { label: string; bg: string; color: string; card: string }> = {
  announcement: { label: "Announcement", bg: "#CAE6FF", color: "#001E30", card: "#F2F8FD" },
  event: { label: "Event", bg: "#D3E5F5", color: "#0C1D29", card: "#F3F6FF" },
  poll: { label: "Poll", bg: "#FFDDB0", color: "#4A2800", card: "#FFF7EC" },
  kudos: { label: "Kudos", bg: "#FFD9E2", color: "#5C1130", card: "#FFF4F6" },
  quote: { label: "Quote", bg: "#EBDCFF", color: "#20142F", card: "#F8F4FF" },
  feedback: { label: "Feedback", bg: "#CDEBD6", color: "#0B3D1F", card: "#F2FAF4" },
};

const APPRECIATE = "👍";
const ist = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...o }).format(new Date(iso));
export const when = (iso: string) => {
  const day = (d: Date) => ist(d.toISOString(), { year: "numeric", month: "2-digit", day: "2-digit" });
  const now = new Date();
  if (day(new Date(iso)) === day(now)) return `Today, ${ist(iso, { hour: "numeric", minute: "2-digit" })}`;
  if (day(new Date(iso)) === day(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return ist(iso, { weekday: "short", day: "numeric", month: "short" });
};
// "Mon 14 Dec, 5:30 pm": when an event starts.
export const startsLine = (iso: string) => `${ist(iso, { weekday: "short", day: "numeric", month: "short" }).replace(",", "")}, ${ist(iso, { hour: "numeric", minute: "2-digit" })}`;
// A post's named author's picture: none for events and anonymous posts.
export const authorPicOf = (p: FeedPost): Pic | null => (p.type === "event" ? null : p.type === "kudos" ? p.fromPic : p.authorPic);

export const initials = (name: string | null | undefined) => {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.length ? words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") : "?";
};

export function Appreciate({ post }: { post: Extract<FeedPost, { reactions: unknown }> }) {
  const react = useReact();
  const mine = post.reactions.find((r) => r.emoji === APPRECIATE)?.mine ?? false;
  return <button type="button" className={`fd-btn ${mine ? "fd-btn-on fd-pop" : "fd-btn-filled"}`} aria-pressed={mine} disabled={react.isPending} style={{ alignSelf: "flex-start" }}
    onClick={() => react.mutate({ id: post.id, emoji: APPRECIATE }, { onError: (e) => toast.error(e.message) })}>{mine ? "Appreciated" : "Appreciate"}</button>;
}

export function RsvpButton({ post, outlined }: { post: Extract<FeedPost, { type: "event" }>; outlined?: boolean }) {
  const rsvp = useFeedRsvp();
  if (post.cancelled) return <span className="fd-xs">Cancelled</span>;
  return <button type="button" aria-pressed={post.mine} className={`fd-btn ${post.mine ? "fd-btn-on" : outlined ? "fd-btn-outlined" : "fd-btn-filled"}`} style={outlined ? { minHeight: 38, fontSize: 13 } : undefined}
    onClick={() => rsvp({ eventId: post.id, going: post.mine ? null : true })}>{post.mine ? "Going" : "I'm in"}</button>;
}

export function PollOptions({ post, compact }: { post: Extract<FeedPost, { type: "poll" }>; compact?: boolean }) {
  const vote = useFeedVote();
  const mineAt = post.options.findIndex((o) => o.mine);
  const voted = mineAt >= 0;
  const closes = post.closesAt ? `closes ${when(post.closesAt)}` : "";
  return (
    <div role="group" aria-label={post.question} style={{ display: "flex", flexDirection: compact ? "row" : "column", flexWrap: compact ? "wrap" : undefined, gap: 6 }}>
      {post.options.map((o, i) => (
        <button key={o.label} type="button" aria-pressed={o.mine} disabled={post.closed} className="fd-opt" data-compact={compact ? "" : undefined}
          onClick={() => vote({ id: post.id, vote: o.mine ? null : i, prev: voted ? mineAt : null, label: o.label, prevLabel: voted ? post.options[mineAt]!.label : "" })}
          style={{ border: o.mine ? "2px solid var(--m3-primary)" : "1px solid #C1C7CE", cursor: post.closed ? "default" : "pointer" }}>
          {o.pct !== null && <span aria-hidden="true" className="fd-opt-fill" style={{ width: `${o.pct}%`, background: o.mine ? "#CAE6FF" : "#EEF0F3" }} />}
          <span style={{ position: "relative", overflowWrap: "anywhere" }}>{o.label}</span>
          {o.pct !== null && <span style={{ position: "relative", flex: "none" }}>{o.pct}%</span>}
        </button>
      ))}
      {!compact && <span className="fd-xs">{voted || post.closed ? `${post.closed ? "Closed · " : ""}${post.total ?? 0} vote${post.total === 1 ? "" : "s"}${!post.closed && closes ? ` · ${closes}` : ""}` : `Results show after you vote${closes ? ` · ${closes}` : ""}`}</span>}
    </div>
  );
}

// "Report": quietly tells admins a post may be inappropriate. They see a count, never who.
// It sits behind the card's ⋯ button so it never competes with the card's own action.
type ReportState = "idle" | "menu" | "asking" | "done";

function ReportMenu({ state, setState }: { state: ReportState; setState: (s: ReportState) => void }) {
  return (
    <span style={{ position: "relative" }}>
      <button type="button" className="fd-more" aria-label="More options for this post" aria-haspopup="menu" aria-expanded={state === "menu"}
        onClick={() => setState(state === "menu" ? "idle" : "menu")}>
        <MoreHorizontal size={20} aria-hidden="true" />
      </button>
      {state === "menu" && (
        <>
          <button type="button" aria-label="Close menu" tabIndex={-1} onClick={() => setState("idle")} style={{ position: "fixed", inset: 0, background: "transparent", border: 0, zIndex: 5, cursor: "default" }} />
          <span role="menu" className="fd-menu" style={{ right: 0, top: 40 }}>
            <button type="button" role="menuitem" className="fd-menuitem" onClick={() => setState("asking")}>Report</button>
          </span>
        </>
      )}
    </span>
  );
}

function ReportConfirm({ id, state, setState }: { id: string; state: ReportState; setState: (s: ReportState) => void }) {
  const [busy, setBusy] = useState(false);
  if (state === "done") return <span className="fd-xs">Reported</span>;
  if (state !== "asking") return null;
  const report = async () => {
    setBusy(true);
    try {
      const res = await send("/api/notices/report", { method: "POST", json: { id } });
      if (!res.ok && res.status !== 409) return toast.error(await readError(res));
      setState("done");
      toast.success("Reported. An admin will take a look.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="group" aria-label="Report this post" style={{ display: "flex", flexDirection: "column", gap: 6, padding: "10px 12px", borderRadius: 12, background: "rgba(255,255,255,.85)" }}>
      <span className="fd-xs" style={{ color: "var(--m3-on-surface)" }}>Report this post to admins? They&apos;ll see it was reported, not by whom.</span>
      <span style={{ display: "flex", gap: 8 }}>
        <button type="button" className="fd-btn fd-btn-filled" disabled={busy} style={{ minHeight: 34, fontSize: 13 }} onClick={report}>Report post</button>
        <button type="button" className="fd-btn fd-btn-text" disabled={busy} style={{ minHeight: 34, fontSize: 13 }} onClick={() => setState("idle")}>Cancel</button>
      </span>
    </div>
  );
}

export function PostCard({ item, style, footer }: { item: FeedPost; style?: CSSProperties; footer?: ReactNode }) {
  const kind = KIND[item.type];
  const [report, setReport] = useState<ReportState>("idle");
  const canReport = "reactions" in item && !item.mine;
  let ini = "?", who = "", meta = "", title = "", body = "", action: ReactNode = null, line = "";
  // The author's picture, for posts with a named author (never events or anonymous posts).
  let pic: Pic | null = null;
  switch (item.type) {
    case "announcement":
      ini = initials(item.authorName ?? "Admin"); pic = item.authorPic; who = `${item.authorName ?? "Admin"} · Admin`; meta = `${when(item.at)}${item.editedAt ? " · edited" : ""}`; title = item.title; body = item.body;
      line = `For everyone${item.pinnedUntil ? ` · pinned until ${when(`${item.pinnedUntil}T12:00:00+05:30`)}` : ""}`;
      break;
    case "event":
      ini = ist(item.startsAt, { day: "numeric" }); who = startsLine(item.startsAt); meta = item.location; title = item.title; body = item.body;
      action = (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <RsvpButton post={item} />
          {!item.cancelled && item.going > 0 && <span className="fd-xs" style={{ fontWeight: 600 }}>{item.going} going</span>}
          <span style={{ flex: 1 }} />
          <Link href={`/feed/events/${encodeURIComponent(item.id)}`} className="fd-link">Open event ›</Link>
        </div>
      );
      break;
    case "poll":
      ini = initials(item.authorName); pic = item.authorPic; who = item.authorName ?? "Someone"; title = item.question; action = <PollOptions post={item} />;
      break;
    case "kudos":
      ini = initials(item.fromName); pic = item.fromPic; who = item.fromName ?? "Someone"; title = `Kudos to ${item.toName ?? "someone"}`; body = item.body; action = <Appreciate post={item} />;
      break;
    case "quote":
      ini = initials(item.authorName); pic = item.authorPic; who = item.authorName ?? "Anonymous"; title = item.title || `“${item.body}”`; body = item.title ? item.body : "";
      line = item.attribution ? `— ${item.attribution}` : ""; action = <Appreciate post={item} />;
      break;
    case "feedback":
      ini = item.authorName ? initials(item.authorName) : "?"; pic = item.authorPic; who = item.authorName ?? "Anonymous"; title = item.title; body = item.body; action = <Appreciate post={item} />;
      break;
  }
  if (item.type !== "announcement" && item.type !== "event") meta = `${item.team ? `${item.team} · ` : ""}${when(item.at)}`;
  const image = (item.type === "quote" || item.type === "feedback") ? item.image : null;
  return (
    <article className="fd-card" style={{ background: kind.card, ...style }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="fd-pill" style={{ background: kind.bg, color: kind.color }}>{kind.label}</span>
        {item.type === "announcement" && item.important && <span className="fd-pill" style={{ background: "#BA1A1A", color: "#fff" }}>Important</span>}
        <span style={{ flex: 1 }} />
        {canReport && report !== "done" && <ReportMenu state={report} setState={setReport} />}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {pic ? <Avatar name={who} pic={pic} size={36} className="fd-ini" /> : <span className="fd-ini" aria-hidden="true">{ini}</span>}
        <span style={{ fontSize: 14, fontWeight: 600, minWidth: 0, overflowWrap: "anywhere" }}>{who}{meta && <span className="fd-xs" style={{ display: "block", fontWeight: 500 }}>{meta}</span>}</span>
      </div>
      {title && <h2 className="fd-card-title">{title}</h2>}
      {body && <p className="fd-card-body">{body}</p>}
      {image && <img src={image} alt="" style={{ width: "100%", maxHeight: 220, objectFit: "cover", borderRadius: 16 }} />}
      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
        {action}
        {line && <span className="fd-xs">{line}</span>}
        {canReport && <ReportConfirm id={item.id} state={report} setState={setReport} />}
        {footer}
      </div>
    </article>
  );
}
