"use client";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Check, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Button, Card, IconCircle, ListRow, QueryState } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { Sheet } from "@/components/m3/sheet";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import type { FeedPost } from "@/lib/feed";
import { FEED_FILTERS, inEarlier, matchesFilter, matchesTeam, myPostLine, normalizeTeam, parseFeedFilter, teamHighlights, type FeedFilter } from "@/lib/feed-rules";
import { useFeed, useMarkFeedSeen, useRsvp } from "@/lib/queries";
import { CatchUp } from "./catch-up";
import { Composer, type Kind } from "./composer";
import { BirthdayCard } from "./birthday-card";
import { PollOptions, PostCard, when } from "./post-card";

const KIND_WORD: Record<FeedPost["type"], string> = { announcement: "Announcement", event: "Event", poll: "Poll", kudos: "Kudos", quote: "Quote", feedback: "Feedback" };

function rowText(post: FeedPost): { title: string; sub: string } {
  const mine = post.type !== "announcement" && post.type !== "event" && post.mine ? myPostLine(post.type === "poll" ? { type: "poll", question: post.question } : post) : null;
  const title = mine ?? (post.type === "announcement" ? `${post.authorName ? `${post.authorName}: ` : ""}${post.title}`
    : post.type === "event" ? post.title
    : post.type === "poll" ? post.question
    : post.type === "kudos" ? `Kudos to ${post.toName ?? "someone"} from ${post.fromName ?? "someone"}`
    : post.image ? `${post.authorName ?? "Someone"} posted a photo` : post.title || post.body.slice(0, 80));
  const tag = "team" in post && post.team ? ` · ${post.team}` : "";
  const sub = post.type === "announcement" && post.important && post.acked
    ? `Important${post.pinnedUntil ? ` · pinned until ${when(`${post.pinnedUntil}T12:00:00+05:30`)}` : ""} · you've seen it`
    : `${KIND_WORD[post.type]}${tag} · ${when(post.at)}`;
  return { title, sub };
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

function StillOpen({ posts }: { posts: FeedPost[] }) {
  const rsvp = useRsvp();
  return (
    <section aria-labelledby="feed-open" className="td-sec">
      <div className="td-sech"><h2 id="feed-open">Still open</h2></div>
      <div className="m3-card" style={{ padding: 0, overflow: "hidden" }}>
        {posts.length === 0 ? <p className="m3-small" style={{ margin: 0, padding: 16 }}>Nothing waiting. Nice.</p> : posts.map((p) => (
          <div key={p.id} className="m3-row" style={{ flexWrap: "wrap" }}>
            <span style={{ flex: 1, minWidth: 160, display: "flex", flexDirection: "column" }}>
              <span>{p.type === "poll" ? p.question : p.type === "event" ? p.title : ""}</span>
              <span className="m3-small">{p.type === "event" ? `Starts ${when(p.startsAt)}` : p.type === "poll" && p.closesAt ? `Closes ${when(p.closesAt)}${p.team ? ` · ${p.team}` : ""}` : p.type === "poll" && p.team ? p.team : ""}</span>
            </span>
            {p.type === "event" && <Button variant="outlined" disabled={rsvp.isPending} onClick={() => rsvp.mutate({ eventId: p.id, going: true }, { onError: (e) => toast.error(e.message) })}>I&apos;m in</Button>}
            {p.type === "poll" && <PollOptions post={p} compact />}
          </div>
        ))}
      </div>
    </section>
  );
}

function Earlier({ posts }: { posts: FeedPost[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#announcement-")) return;
    const id = decodeURIComponent(hash.slice("#announcement-".length));
    if (posts.some((p) => p.id === id)) setOpenId(id);
  }, [posts]);
  const open = openId ? posts.find((p) => p.id === openId) ?? null : null;
  return (
    <section aria-labelledby="feed-earlier" className="td-sec">
      <div className="td-sech"><h2 id="feed-earlier">Earlier</h2></div>
      <div className="m3-card" style={{ padding: 0, overflow: "hidden" }}>
        {posts.length === 0 ? <p className="m3-small" style={{ margin: 0, padding: 16 }}>Nothing older yet.</p> : posts.slice(0, 30).map((p) => {
          const { title, sub } = rowText(p);
          const who = p.type === "kudos" ? p.fromName : p.type === "announcement" ? p.authorName : p.type === "event" ? null : p.authorName;
          return (
            <button key={p.id} type="button" className="m3-row" onClick={() => setOpenId(p.id)}>
              <Avatar name={who ?? "inhouse"} size={36} />
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", textAlign: "left" }}><span style={{ overflowWrap: "anywhere" }}>{title}</span><span className="m3-small">{sub}</span></span>
            </button>
          );
        })}
      </div>
      {open && (
        <Sheet open onClose={() => setOpenId(null)} label="Post">
          <PostCard item={open} style={{ boxShadow: "none" }} />
        </Sheet>
      )}
    </section>
  );
}

// All / Announcements / Events / Polls / Kudos / Posts, kept in the URL (?filter=). Only kinds
// that have posts get a chip, plus the one that's selected.
function KindChips({ posts, selected, onSelect }: { posts: FeedPost[]; selected: FeedFilter | null; onSelect: (f: FeedFilter | null) => void }) {
  const kinds = (Object.keys(FEED_FILTERS) as FeedFilter[]).filter((k) => k === selected || posts.some((p) => matchesFilter(p, k)));
  if (kinds.length < 2 && !selected) return null;
  return (
    <div role="group" aria-label="Filter by kind" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
      <button type="button" className="m3a-chip" aria-pressed={!selected} style={{ minHeight: 40, padding: "0 14px", flex: "none" }} onClick={() => onSelect(null)}>All</button>
      {kinds.map((k) => (
        <button key={k} type="button" className="m3a-chip" aria-pressed={selected === k} style={{ minHeight: 40, padding: "0 14px", flex: "none" }}
          onClick={() => onSelect(selected === k ? null : k)}>{FEED_FILTERS[k]}</button>
      ))}
    </div>
  );
}

// A kind is picked: every matching post as a card, newest first. Browsing like this doesn't move
// the seen watermark; the catch-up stack comes back when the filter is cleared.
function FilteredPosts({ filter, posts }: { filter: FeedFilter; posts: FeedPost[] }) {
  return (
    <section aria-label={FEED_FILTERS[filter]} className="td-sec">
      {posts.length === 0 ? (
        <Card><span className="m3-title">No {FEED_FILTERS[filter].toLowerCase()} yet</span></Card>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))", gap: 16, alignItems: "start" }}>
          {posts.map((p) => <PostCard key={p.id} item={p} style={{ boxShadow: "none" }} />)}
        </div>
      )}
    </section>
  );
}

type TeamHighlightGroup = { team: string; latest: FeedPost; updates: FeedPost[] };

// Team highlights (board: M3TeamsBirthdays, frame 3). A post's team is its author's Zoho
// department, so there's nothing to tag; the section is hidden when no post has a team.
function TeamHighlights({ teams, highlights, selected, matching, onSelect, onShare }: {
  teams: string[];
  highlights: TeamHighlightGroup[];
  selected: string | null;
  matching: FeedPost[];
  onSelect: (team: string | null) => void;
  onShare: () => void;
}) {
  return (
    <section aria-labelledby="feed-highlights" className="td-sec">
      <div className="td-sech">
        <h2 id="feed-highlights">{selected ? `Team: ${selected}` : "Team highlights"}</h2>
        <Button variant="text" onClick={onShare}>Share update</Button>
      </div>
      <div role="group" aria-label="Filter by team" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="m3a-chip" aria-pressed={!selected} style={{ minHeight: 40, padding: "0 14px" }} onClick={() => onSelect(null)}>
          All teams
        </button>
        {teams.map((t) => {
          const active = !!selected && selected.toLowerCase() === t.toLowerCase();
          return (
            <button key={t} type="button" className="m3a-chip" aria-pressed={active} style={{ minHeight: 40, padding: "0 14px" }}
              onClick={() => onSelect(active ? null : t)}>
              {t}
            </button>
          );
        })}
      </div>
      {selected ? (
        matching.length === 0 ? (
          <Card className="m3-stack" style={{ alignItems: "flex-start" }}>
            <span className="m3-title">Nothing from {selected} yet</span>
          </Card>
        ) : (
          <div className="m3-stack">
            {matching.map((item) => <PostCard key={item.id} item={item} style={{ boxShadow: "none" }} />)}
          </div>
        )
      ) : (
        <div className="m3-card" style={{ padding: 0, overflow: "hidden" }}>
          {highlights.map((h) => (
            <ListRow
              key={h.team}
              chevron
              onClick={() => onSelect(h.team)}
              leading={<IconCircle tone="primary"><Users size={18} /></IconCircle>}
              title={h.team}
              subtitle={rowText(h.latest).title}
              trailing={<span className="m3-small">{when(h.latest.at)}</span>}
            />
          ))}
        </div>
      )}
    </section>
  );
}

// The catch-up Feed from the Material 3 prototype: what's new since you last looked, one card at a
// time on phones (all at once on a laptop), then what's still waiting for your answer, then the rest.
export function FeedPage() {
  // Always refetch on arrival: the shell's badge keeps an older copy of the feed in the cache.
  const feed = useFeed({ refetchOnMount: "always" });
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const replace = useWorkspaceReplace();
  const wide = useWide();
  const [index, setIndex] = useState(0);
  const [compose, setCompose] = useState<{ kind?: Kind; to?: string; occasion?: "birthday" | "anniversary" } | null>(null);
  const data = feed.data;

  // Which cards are in the stack, and their order, is fixed when the page first loads, so answering
  // a card (which refetches) or the watermark moving never reshuffles what the person is reading.
  // Each card still shows the latest data for its post.
  const [frozen, setFrozen] = useState<{ ids: string[] } | null>(null);
  useEffect(() => {
    if (!data || frozen || !feed.isFetchedAfterMount) return;
    setFrozen({ ids: data.newIds });
  }, [data, frozen, feed.isFetchedAfterMount]);
  const stack = useMemo<FeedPost[]>(() => {
    if (!data || !frozen) return [];
    const byId = new Map(data.posts.map((p) => [p.id, p]));
    return frozen.ids.map((id) => byId.get(id)).filter((p): p is FeedPost => !!p).sort((a, b) => a.at.localeCompare(b.at));
  }, [data, frozen]);

  const highlights = useMemo(
    () => (data ? teamHighlights(data.posts as (FeedPost & { team?: string | null })[]) : []),
    [data],
  );

  if (!data || !frozen) return <div className="m3 m3-page m3-today m3-stack"><PageHead eyebrow="Team updates" title="Feed" art="feed" /><QueryState error={feed.error} onRetry={() => feed.refetch()} what="the feed" /></div>;

  const rawTeam = normalizeTeam(searchParams.get("team"));
  const selectedTeam = rawTeam
    ? data.teams.find((t) => t.toLowerCase() === rawTeam.toLowerCase()) ?? rawTeam
    : null;
  const selectTeam = (next: string | null) => {
    const qp = new URLSearchParams(searchParams.toString());
    if (next) qp.set("team", next);
    else qp.delete("team");
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const matchingHighlights = selectedTeam
    ? data.posts.filter((p) => matchesTeam(p as { team?: string | null }, selectedTeam))
    : [];
  const showTeams = data.teams.length > 0;
  const filter = parseFeedFilter(searchParams.get("filter"));
  const selectFilter = (next: FeedFilter | null) => {
    const qp = new URLSearchParams(searchParams.toString());
    if (next) qp.set("filter", next);
    else qp.delete("filter");
    const qs = qp.toString();
    setIndex(0);
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const filtered = filter ? data.posts.filter((p) => matchesFilter(p, filter) && (!selectedTeam || matchesTeam(p as { team?: string | null }, selectedTeam))) : [];
  // Birthdays today stay pinned at the top all day (board: M3TeamsBirthdays, frames 1 and 2).
  const birthdays = data.celebrations.filter((c) => c.today && c.type === "birthday");

  const stackIds = new Set(stack.map((s) => s.id));
  const open = data.open.map((id) => data.posts.find((p) => p.id === id)).filter((p): p is FeedPost => !!p);
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const earlier = data.posts.filter((p) => inEarlier(p, stackIds, today));
  const inStack = !filter && !wide && index < stack.length;
  const newOnScreen = !filter && wide && stack.length > 0;
  const waiting = open.length;
  const wish = (email: string) => setCompose({ kind: "kudos", to: email, occasion: "birthday" });

  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead eyebrow="Team updates" title="Feed" art="feed"
        subtitle={filter ? undefined : inStack ? `${index + 1} of ${stack.length} new since yesterday` : newOnScreen ? `${stack.length} new since yesterday` : "Nothing new since yesterday"}
        actions={<Button onClick={() => setCompose({})}><Plus size={18} aria-hidden="true" />Post</Button>} />
      {birthdays.length > 0 && <BirthdayCard people={birthdays} onWish={wish} />}
      <KindChips posts={data.posts} selected={filter} onSelect={selectFilter} />
      {filter && <FilteredPosts filter={filter} posts={filtered} />}
      {!filter && selectedTeam && showTeams && (
        <TeamHighlights
          teams={data.teams}
          highlights={highlights}
          selected={selectedTeam}
          matching={matchingHighlights}
          onSelect={selectTeam}
          onShare={() => setCompose({})}
        />
      )}
      {inStack && <CatchUp items={stack} index={index} onIndex={setIndex} seenAt={data.seenAt} />}
      {newOnScreen && (
        <section aria-label="New posts" className="td-sec">
          <div className="td-sech"><h2>New since yesterday</h2></div>
          <div className="td-team">
            {stack.map((item) => <PostCard key={item.id} item={item} style={{ height: "100%", boxShadow: "none" }} />)}
          </div>
          <WideSeen at={stack[stack.length - 1].at} seenAt={data.seenAt} />
        </section>
      )}
      {filter ? null : inStack ? (
        <>
          {!selectedTeam && showTeams && (
            <TeamHighlights teams={data.teams} highlights={highlights} selected={null} matching={[]} onSelect={selectTeam} onShare={() => setCompose({})} />
          )}
          <Earlier posts={earlier} />
        </>
      ) : (
        <div className="td-two">
          <div className="m3-stack" style={{ gap: 22, minWidth: 0 }}>
            {/* On a laptop the new posts are right above, so "caught up" would only repeat them. */}
            {!newOnScreen && <Card className="m3-stack td-caughtup">
              <span aria-hidden="true" style={{ flex: "none", width: wide ? 44 : 56, height: wide ? 44 : 56, borderRadius: 28, background: "var(--m3-success-container)", color: "var(--m3-on-success-container)", display: "grid", placeItems: "center" }}><Check size={wide ? 22 : 28} /></span>
              <div className="m3-stack" style={{ gap: 4, alignItems: wide ? "flex-start" : "center" }}>
                <h2 className="m3-title" style={{ fontSize: wide ? 18 : 22, lineHeight: wide ? "24px" : "28px" }}>You&apos;re all caught up</h2>
                <p className="m3-body" style={{ margin: 0 }}>{waiting ? `You've seen everything new. ${waiting === 1 ? "1 thing is" : `${waiting} things are`} still waiting for an answer.` : "You've seen and answered everything new. Older posts are below."}</p>
              </div>
              {!wide && stack.length > 0 && <Button variant="outlined" onClick={() => setIndex(0)}>Start over</Button>}
            </Card>}
            {!selectedTeam && showTeams && (
              <TeamHighlights teams={data.teams} highlights={highlights} selected={null} matching={[]} onSelect={selectTeam} onShare={() => setCompose({})} />
            )}
            <Earlier posts={earlier} />
          </div>
          <div className="td-rail-first" style={{ minWidth: 0 }}>
            <StillOpen posts={newOnScreen ? open.filter((p) => !stackIds.has(p.id)) : open} />
          </div>
        </div>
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

// On a laptop every new post is on screen at once, so they're all seen as soon as they show.
function WideSeen({ at, seenAt }: { at: string; seenAt: string }) {
  const [done, setDone] = useState(false);
  const markSeen = useMarkFeedSeen().mutate;
  useEffect(() => { if (!done && at > seenAt) { setDone(true); markSeen(at); } }, [at, seenAt, done, markSeen]);
  return null;
}
