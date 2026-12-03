"use client";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Check, FolderKanban, Plus } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Button, Card, IconCircle, ListRow, QueryState } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { Sheet } from "@/components/m3/sheet";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import type { FeedPost } from "@/lib/feed";
import { collectProjects, inEarlier, matchesProject, myPostLine, normalizeProject, projectHighlights } from "@/lib/feed-rules";
import { useFeed, useMarkFeedSeen, useRemoveNotice, useRsvp } from "@/lib/queries";
import { CatchUp } from "./catch-up";
import { Composer, type Kind } from "./composer";
import { PollOptions, PostCard, when, type BirthdayItem, type CardItem } from "./post-card";

const KIND_WORD: Record<FeedPost["type"], string> = { announcement: "Announcement", event: "Event", poll: "Poll", kudos: "Kudos", quote: "Quote", feedback: "Feedback" };

function rowText(post: FeedPost): { title: string; sub: string } {
  const mine = post.type !== "announcement" && post.type !== "event" && post.mine ? myPostLine(post.type === "poll" ? { type: "poll", question: post.question } : post) : null;
  const title = mine ?? (post.type === "announcement" ? `${post.authorName ? `${post.authorName}: ` : ""}${post.title}`
    : post.type === "event" ? post.title
    : post.type === "poll" ? post.question
    : post.type === "kudos" ? `Kudos to ${post.toName ?? "someone"} from ${post.fromName ?? "someone"}`
    : post.image ? `${post.authorName ?? "Someone"} posted a photo` : post.title || post.body.slice(0, 80));
  const tag = "project" in post && post.project ? ` · ${post.project}` : "";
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
              <span className="m3-small">{p.type === "event" ? `Starts ${when(p.startsAt)}` : p.type === "poll" && p.closesAt ? `Closes ${when(p.closesAt)}${p.project ? ` · ${p.project}` : ""}` : p.type === "poll" && p.project ? p.project : ""}</span>
            </span>
            {p.type === "event" && <Button variant="outlined" disabled={rsvp.isPending} onClick={() => rsvp.mutate({ eventId: p.id, going: true }, { onError: (e) => toast.error(e.message) })}>I&apos;m in</Button>}
            {p.type === "poll" && <PollOptions post={p} compact />}
          </div>
        ))}
      </div>
    </section>
  );
}

function Earlier({ posts, canModerate, onWish }: { posts: FeedPost[]; canModerate: boolean; onWish: (email: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#announcement-")) return;
    const id = decodeURIComponent(hash.slice("#announcement-".length));
    if (posts.some((p) => p.id === id)) setOpenId(id);
  }, [posts]);
  const open = openId ? posts.find((p) => p.id === openId) ?? null : null;
  const remove = useRemoveNotice();
  const removable = open && open.type !== "announcement" && open.type !== "event" && canModerate;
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
          <PostCard item={open} onWish={onWish} style={{ boxShadow: "none" }}
            footer={removable ? <Button variant="text" style={{ alignSelf: "flex-start" }} disabled={remove.isPending} onClick={() => remove.mutate({ id: open.id }, { onSuccess: () => { toast.success("Post removed"); setOpenId(null); }, onError: (e) => toast.error(e.message) })}>Remove post</Button> : null} />
        </Sheet>
      )}
    </section>
  );
}

type ProjectHighlightGroup = { project: string; latest: FeedPost; updates: FeedPost[] };

function ProjectHighlights({
  projects,
  highlights,
  selected,
  matching,
  onSelect,
  onShare,
  onWish,
}: {
  projects: string[];
  highlights: ProjectHighlightGroup[];
  selected: string | null;
  matching: FeedPost[];
  onSelect: (project: string | null) => void;
  onShare: (project?: string) => void;
  onWish: (email: string) => void;
}) {
  return (
    <section aria-labelledby="feed-highlights" className="td-sec">
      <div className="td-sech">
        <h2 id="feed-highlights">{selected ? `Project: ${selected}` : "Project highlights"}</h2>
        <Button variant="text" onClick={() => onShare(selected ?? undefined)}>
          {selected ? "Share update" : "Share progress"}
        </Button>
      </div>
      {projects.length > 0 && (
        <div role="group" aria-label="Filter by project" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="m3a-chip" aria-pressed={!selected} style={{ minHeight: 40, padding: "0 14px" }} onClick={() => onSelect(null)}>
            All projects
          </button>
          {projects.map((p) => {
            const active = !!selected && selected.toLowerCase() === p.toLowerCase();
            return (
              <button key={p} type="button" className="m3a-chip" aria-pressed={active} style={{ minHeight: 40, padding: "0 14px" }}
                onClick={() => onSelect(active ? null : p)}>
                {p}
              </button>
            );
          })}
        </div>
      )}
      {selected ? (
        matching.length === 0 ? (
          <Card className="m3-stack" style={{ alignItems: "flex-start" }}>
            <span className="m3-title">No progress highlights for {selected} yet</span>
            <span className="m3-small">Share a feedback note, quote, kudos, or poll tagged with this project to start the log.</span>
            <Button variant="tonal" onClick={() => onShare(selected)}>Share an update</Button>
          </Card>
        ) : (
          <div className="m3-stack">
            {matching.map((item) => <PostCard key={item.id} item={item} onWish={onWish} style={{ boxShadow: "none" }} />)}
          </div>
        )
      ) : highlights.length === 0 ? (
        <Card className="m3-stack" style={{ alignItems: "flex-start" }}>
          <span className="m3-title">No project updates tagged yet</span>
          <span className="m3-small">Pick a project when you post to collect team progress highlights here.</span>
          <Button variant="tonal" onClick={() => onShare()}>Share progress</Button>
        </Card>
      ) : (
        <div className="m3-card" style={{ padding: 0, overflow: "hidden" }}>
          {highlights.map((h) => (
            <ListRow
              key={h.project}
              chevron
              onClick={() => onSelect(h.project)}
              leading={<IconCircle tone="primary"><FolderKanban size={18} /></IconCircle>}
              title={h.project}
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
  const [compose, setCompose] = useState<{ kind?: Kind; to?: string; project?: string } | null>(null);
  const data = feed.data;

  // Which cards are in the stack, and their order, is fixed when the page first loads, so answering
  // a card (which refetches) or the watermark moving never reshuffles what the person is reading.
  // Each card still shows the latest data for its post.
  const [frozen, setFrozen] = useState<{ ids: string[]; birthdays: BirthdayItem[] } | null>(null);
  useEffect(() => {
    if (!data || frozen || !feed.isFetchedAfterMount) return;
    const birthdays: BirthdayItem[] = data.celebrations.filter((c) => c.today && c.type === "birthday").map((c): BirthdayItem => ({ type: "birthday", id: `bday-${c.id}`, name: c.name, email: c.email, at: new Date(`${c.date.slice(0, 10)}T00:00:00+05:30`).toISOString() })).filter((b) => b.at > data.seenAt);
    setFrozen({ ids: data.newIds, birthdays });
  }, [data, frozen, feed.isFetchedAfterMount]);
  const stack = useMemo<CardItem[]>(() => {
    if (!data || !frozen) return [];
    const byId = new Map(data.posts.map((p) => [p.id, p]));
    const posts = frozen.ids.map((id) => byId.get(id)).filter((p): p is FeedPost => !!p);
    return [...posts, ...frozen.birthdays].sort((a, b) => a.at.localeCompare(b.at));
  }, [data, frozen]);

  const allProjects = useMemo(
    () => (data ? collectProjects([data.myProject, ...data.projects]) : []),
    [data],
  );
  const highlights = useMemo(
    () => (data ? projectHighlights(data.posts as (FeedPost & { project?: string | null })[], allProjects) : []),
    [data, allProjects],
  );

  if (!data || !frozen) return <div className="m3 m3-page m3-today m3-stack"><PageHead eyebrow="Team updates" title="Feed" /><QueryState error={feed.error} onRetry={() => feed.refetch()} what="the feed" /></div>;

  const rawProject = normalizeProject(searchParams.get("project"));
  const selectedProject = rawProject
    ? allProjects.find((p) => p.toLowerCase() === rawProject.toLowerCase()) ?? rawProject
    : null;
  const selectProject = (next: string | null) => {
    const qp = new URLSearchParams(searchParams.toString());
    if (next) qp.set("project", next);
    else qp.delete("project");
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const matchingHighlights = selectedProject
    ? data.posts.filter((p) => matchesProject(p as { project?: string | null }, selectedProject))
    : [];
  const showProjects = highlights.length > 0 || allProjects.length > 0 || !!selectedProject;

  const stackIds = new Set(stack.map((s) => s.id));
  const open = data.open.map((id) => data.posts.find((p) => p.id === id)).filter((p): p is FeedPost => !!p);
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const earlier = data.posts.filter((p) => inEarlier(p, stackIds, today));
  const inStack = !wide && index < stack.length;
  const waiting = open.length;
  const wish = (email: string) => setCompose({ kind: "kudos", to: email });

  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead eyebrow="Team updates" title="Feed"
        subtitle={inStack ? `${index + 1} of ${stack.length} new since yesterday` : wide && stack.length ? "New posts first, then everything else" : "Nothing new since yesterday"}
        actions={<Button onClick={() => setCompose(selectedProject ? { project: selectedProject } : {})}><Plus size={18} aria-hidden="true" />Post</Button>} />
      {selectedProject && showProjects && (
        <ProjectHighlights
          projects={allProjects}
          highlights={highlights}
          selected={selectedProject}
          matching={matchingHighlights}
          onSelect={selectProject}
          onShare={(project) => setCompose(project ? { project } : {})}
          onWish={wish}
        />
      )}
      {inStack && <CatchUp items={stack} index={index} onIndex={setIndex} seenAt={data.seenAt} onWish={wish} />}
      {wide && stack.length > 0 && (
        <section aria-label="New posts" className="td-sec">
          <div className="td-sech">
            <h2>New since yesterday</h2>
            <span className="m3-small" style={{ fontWeight: 700, letterSpacing: ".06em" }}>NEW SINCE YESTERDAY · {stack.length}</span>
          </div>
          <div className="td-team">
            {stack.map((item) => <PostCard key={item.id} item={item} onWish={wish} style={{ height: "100%", boxShadow: "none" }} />)}
          </div>
          <WideSeen at={stack[stack.length - 1].at} seenAt={data.seenAt} />
        </section>
      )}
      {inStack ? (
        <>
          {!selectedProject && showProjects && (
            <ProjectHighlights
              projects={allProjects}
              highlights={highlights}
              selected={null}
              matching={[]}
              onSelect={selectProject}
              onShare={(project) => setCompose(project ? { project } : {})}
              onWish={wish}
            />
          )}
          <Earlier posts={earlier} canModerate={data.canModerate} onWish={wish} />
        </>
      ) : (
        <div className="td-two">
          <div className="m3-stack" style={{ gap: 22, minWidth: 0 }}>
            <Card className="m3-stack td-caughtup">
              <span aria-hidden="true" style={{ flex: "none", width: wide ? 44 : 56, height: wide ? 44 : 56, borderRadius: 28, background: "var(--m3-success-container)", color: "var(--m3-on-success-container)", display: "grid", placeItems: "center" }}><Check size={wide ? 22 : 28} /></span>
              <div className="m3-stack" style={{ gap: 4, alignItems: wide ? "flex-start" : "center" }}>
                <h2 className="m3-title" style={{ fontSize: wide ? 18 : 22, lineHeight: wide ? "24px" : "28px" }}>You&apos;re all caught up</h2>
                <p className="m3-body" style={{ margin: 0 }}>{waiting ? `You've seen everything new. ${waiting === 1 ? "1 thing is" : `${waiting} things are`} still waiting for an answer.` : "You've seen and answered everything new. Older posts are below."}</p>
              </div>
              {!wide && stack.length > 0 && <Button variant="outlined" onClick={() => setIndex(0)}>Start over</Button>}
            </Card>
            {!selectedProject && showProjects && (
              <ProjectHighlights
                projects={allProjects}
                highlights={highlights}
                selected={null}
                matching={[]}
                onSelect={selectProject}
                onShare={(project) => setCompose(project ? { project } : {})}
                onWish={wish}
              />
            )}
            <Earlier posts={earlier} canModerate={data.canModerate} onWish={wish} />
          </div>
          <div className="td-rail-first" style={{ minWidth: 0 }}>
            <StillOpen posts={open} />
          </div>
        </div>
      )}
      {compose && (
        <Composer
          people={data.people}
          projects={data.projects}
          myProject={data.myProject}
          start={compose.kind || compose.to || compose.project ? compose : undefined}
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
