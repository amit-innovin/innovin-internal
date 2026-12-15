"use client";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Check, Plus, X } from "lucide-react";
import { Button, QueryState } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import type { Feed, FeedPost } from "@/lib/feed";
import { inEarlier, normalizeTeam, parseFeedFilter, type FeedFilter } from "@/lib/feed-rules";
import { useFeed } from "@/lib/queries";
import { AllPosts } from "./all-posts";
import { CatchUp } from "./catch-up";
import { CelebrationsRow } from "./celebrations-row";
import { Composer, type Kind } from "./composer";
import { PostCard } from "./post-card";
import { WaitingOnYou } from "./waiting-on-you";

type Open = Extract<FeedPost, { type: "poll" | "event" }>;
const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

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

function Header({ subtitle, onPost }: { subtitle?: string; onPost?: () => void }) {
  return (
    <section className="fd-head">
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span className="fd-eyebrow">Team updates</span>
        <h1 className="fd-title">Feed</h1>
        {subtitle && <span className="fd-xs" style={{ fontSize: 13 }}>{subtitle}</span>}
      </div>
      {onPost && <Button onClick={onPost}><Plus size={18} aria-hidden="true" />Post</Button>}
    </section>
  );
}

function CaughtUp({ waiting, onRestart }: { waiting: number; onRestart?: () => void }) {
  return (
    <div className="fd-caught">
      <span aria-hidden="true" className="fd-caught-tick"><Check size={28} strokeWidth={2.6} /></span>
      <h2 style={{ margin: 0, fontSize: 22, lineHeight: "28px" }}>You&apos;re all caught up</h2>
      <p style={{ margin: 0, fontSize: 15, color: "var(--m3-on-surface-variant)" }}>
        {waiting ? `You've seen everything new. ${waiting} still waiting on you.` : "You've seen everything new and answered everything."}
      </p>
      {onRestart && <button type="button" className="fd-btn fd-btn-outlined" onClick={onRestart}>Start over</button>}
    </div>
  );
}

// The Feed (design: FeedPhone / FeedDesktop). Phone: Celebrations, New since yesterday (one card
// at a time), Waiting on you, All posts. Laptop: the lists on the left, and a sticky pane on the
// right holding the catch-up stack or the post you picked.
export function FeedPage() {
  // Always refetch on arrival: the shell's badge keeps an older copy of the feed in the cache.
  const feed = useFeed({ refetchOnMount: "always" });
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const replace = useWorkspaceReplace();
  const wide = useWide();
  const [index, setIndex] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [compose, setCompose] = useState<{ kind?: Kind; to?: string; occasion?: "birthday" | "anniversary"; years?: number } | null>(null);
  const data = feed.data;

  // What's in the stack and in Waiting on you is fixed when the page first loads, so answering
  // (which refetches) or the watermark moving never reshuffles what the person is reading.
  // Each card and row still shows the latest data for its post.
  const [frozen, setFrozen] = useState<{ ids: string[]; open: string[]; newIds: Set<string> } | null>(null);
  useEffect(() => {
    if (!data || frozen || !feed.isFetchedAfterMount) return;
    setFrozen({ ids: data.newIds, open: data.open, newIds: new Set(data.newIds) });
  }, [data, frozen, feed.isFetchedAfterMount]);
  const byId = useMemo(() => new Map((data?.posts ?? []).map((p) => [p.id, p])), [data]);
  const stack = useMemo<FeedPost[]>(() => (frozen ? frozen.ids.map((id) => byId.get(id)).filter((p): p is FeedPost => !!p).sort((a, b) => a.at.localeCompare(b.at)) : []), [frozen, byId]);
  const waiting = useMemo<Open[]>(() => (frozen ? frozen.open.map((id) => byId.get(id)).filter((p): p is Open => p?.type === "poll" || p?.type === "event") : []), [frozen, byId]);

  // A link to #announcement-<id> opens that post.
  useEffect(() => {
    const hash = window.location.hash;
    if (!data || !hash.startsWith("#announcement-")) return;
    const id = decodeURIComponent(hash.slice("#announcement-".length));
    if (data.posts.some((p) => p.id === id)) setOpenId(id);
  }, [data]);

  if (!data || !frozen) return <div className="m3 m3-page fd-page"><Header /><QueryState error={feed.error} onRetry={() => feed.refetch()} what="the feed" /></div>;

  const rawTeam = normalizeTeam(searchParams.get("team"));
  const team = rawTeam ? data.teams.find((t) => t.toLowerCase() === rawTeam.toLowerCase()) ?? rawTeam : null;
  const filter = parseFeedFilter(searchParams.get("filter"));
  const change = (patch: { filter?: FeedFilter | null; team?: string | null }) => {
    const qp = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) v ? qp.set(k, v) : qp.delete(k);
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const today = todayIST();
  // An important announcement whose sheet is still due reaches people through that sheet first.
  const listed = data.posts.filter((p) => inEarlier(p, new Set(), today));
  const catching = index < stack.length;
  const left = waiting.filter((p) => (p.type === "poll" ? !p.options.some((o) => o.mine) && !p.closed : !p.mine && !p.cancelled)).length;
  const restart = stack.length > 0 ? () => setIndex(0) : undefined;
  const selected = openId ? byId.get(openId) ?? null : null;
  const wish = (c: Feed["celebrations"][number]) => setCompose({ kind: "kudos", to: c.email, occasion: c.type, years: c.years });

  const celebrations = <CelebrationsRow people={data.celebrations} today={today} onWish={wish} />;
  const waitingOn = <WaitingOnYou posts={waiting} />;
  const all = <AllPosts posts={listed} teams={data.teams} newIds={frozen.newIds} filter={filter} team={team} wide={wide} selectedId={wide ? openId : null} onChange={change} onOpen={setOpenId} />;
  const catchUp = catching
    ? <CatchUp items={stack} index={index} onIndex={setIndex} seenAt={data.seenAt} wide={wide} />
    : <CaughtUp waiting={left} onRestart={restart} />;
  const newCount = <span className="fd-xs">{catching ? `${stack.length - index} left` : "All seen"}</span>;

  return (
    <div className="m3 m3-page fd-page">
      <Header subtitle={catching ? `${index + 1} of ${stack.length} new since yesterday` : "Nothing new since yesterday"} onPost={() => setCompose({})} />
      {wide ? (
        <div className="fd-grid">
          <div className="fd-col">
            {celebrations}
            {waitingOn}
            {all}
          </div>
          <aside className="fd-pane" aria-label={selected ? "Post" : "New since yesterday"}>
            <div className="fd-h2" style={{ alignItems: "center", minHeight: 34 }}>
              <h2>{selected ? "Post" : "New since yesterday"}</h2>
              {selected
                ? <button type="button" className="fd-btn fd-btn-text" style={{ minHeight: 32, fontSize: 13 }} onClick={() => setOpenId(null)}>Back to new posts <X size={14} aria-hidden="true" /></button>
                : newCount}
            </div>
            {selected ? <PostCard key={selected.id} item={selected} style={{ minHeight: 380 }} /> : catchUp}
          </aside>
        </div>
      ) : (
        <>
          {celebrations}
          <section aria-labelledby="fd-new" className="fd-sec">
            <div className="fd-h2"><h2 id="fd-new">New since yesterday</h2>{newCount}</div>
            {catchUp}
          </section>
          {waitingOn}
          {all}
          <Sheet open={!!selected} onClose={() => setOpenId(null)} label="Post">
            {selected && <PostCard item={selected} style={{ boxShadow: "none" }} />}
          </Sheet>
        </>
      )}
      {compose && (
        <Composer
          people={data.people}
          start={compose.kind || compose.to ? compose : undefined}
          onClose={() => setCompose(null)}
        />
      )}
    </div>
  );
}
