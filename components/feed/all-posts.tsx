"use client";
import { useEffect, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { Sheet } from "@/components/m3/sheet";
import type { FeedPost } from "@/lib/feed";
import { FEED_FILTERS, matchesFilter, matchesTeam, myPostLine, type FeedFilter } from "@/lib/feed-rules";
import { Avatar } from "@/components/m3";
import { KIND, authorPicOf, initials, when } from "./post-card";

const KIND_WORD: Record<FeedPost["type"], string> = { announcement: "Announcement", event: "Event", poll: "Poll", kudos: "Kudos", quote: "Quote", feedback: "Feedback" };

export function rowText(post: FeedPost): { title: string; sub: string; who: string | null } {
  const mine = post.type !== "announcement" && post.type !== "event" && post.mine ? myPostLine(post.type === "poll" ? { type: "poll", question: post.question } : post) : null;
  const title = mine ?? (post.type === "announcement" ? post.title
    : post.type === "event" ? post.title
    : post.type === "poll" ? post.question
    : post.type === "kudos" ? `Kudos to ${post.toName ?? "someone"} from ${post.fromName ?? "someone"}`
    : post.image ? `${post.authorName ?? "Someone"} posted a photo` : post.title || post.body.slice(0, 80));
  const word = post.type === "announcement" && post.important ? "Important announcement" : KIND_WORD[post.type];
  const team = "team" in post && post.team ? ` · ${post.team}` : "";
  const who = post.type === "kudos" ? post.fromName : post.type === "event" ? null : post.authorName;
  return { title, sub: `${word} · ${when(post.at)}${team}`, who };
}

function TeamPicker({ teams, team, wide, onTeam }: { teams: string[]; team: string | null; wide: boolean; onTeam: (t: string | null) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || !wide) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, wide]);
  if (teams.length === 0 && !team) return null;
  const pick = (t: string | null) => { setOpen(false); onTeam(t); };
  const options = [null, ...teams];
  const same = (t: string | null) => (t ?? "").toLowerCase() === (team ?? "").toLowerCase();
  return (
    <span style={{ position: "relative" }}>
      <button type="button" className="fd-team" aria-haspopup={wide ? "menu" : "dialog"} aria-expanded={open} onClick={() => setOpen(!open)}>{team ?? "All teams"} ▾</button>
      {open && wide && (
        <>
          <button type="button" aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, background: "transparent", border: 0, zIndex: 5, cursor: "default" }} />
          <span role="menu" aria-label="Team" className="fd-menu" style={{ right: 0, top: 40, minWidth: 180 }}>
            {options.map((t) => (
              <button key={t ?? ""} type="button" role="menuitemradio" aria-checked={same(t)} className="fd-menuitem" style={{ justifyContent: "space-between", background: same(t) ? "#EBEEF4" : undefined }} onClick={() => pick(t)}>
                {t ?? "All teams"}{same(t) && <Check size={16} aria-hidden="true" />}
              </button>
            ))}
          </span>
        </>
      )}
      {!wide && (
        <Sheet open={open} onClose={() => setOpen(false)} label="Team">
          <strong style={{ fontSize: 20 }}>Team</strong>
          <div role="radiogroup" aria-label="Team" style={{ display: "flex", flexDirection: "column" }}>
            {options.map((t, i) => (
              <button key={t ?? ""} type="button" role="radio" aria-checked={same(t)} className="fd-lrow" style={{ borderTopColor: i ? undefined : "transparent" }} onClick={() => pick(t)}>
                <span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{t ?? "All teams"}</span>
                {same(t) && <Check size={18} aria-hidden="true" color="var(--m3-primary)" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </span>
  );
}

// All posts: one list, filtered by kind (?filter=) and team (?team=); the filters touch only this
// list. Rows open the post: in a sheet on phones, in the right-hand pane on a laptop.
export function AllPosts({ posts, teams, newIds, filter, team, wide, selectedId, onChange, onOpen }: {
  posts: FeedPost[];
  teams: string[];
  newIds: Set<string>;
  filter: FeedFilter | null;
  team: string | null;
  wide: boolean;
  selectedId: string | null;
  onChange: (patch: { filter?: FeedFilter | null; team?: string | null }) => void;
  onOpen: (id: string) => void;
}) {
  const [more, setMore] = useState(false);
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const shown = posts.filter((p) => matchesFilter(p, filter) && matchesTeam(p as { team?: string | null }, team));
  const limit = wide ? 5 : 4;
  const rows = more ? shown : shown.slice(0, limit);
  const what = `${filter ? FEED_FILTERS[filter].toLowerCase() : "posts"}${team ? ` from ${team}` : ""}`;
  const open = (id: string) => { setOpened((s) => new Set(s).add(id)); onOpen(id); };
  return (
    <section aria-labelledby="fd-all" className="fd-sec">
      <div className="fd-h2" style={{ alignItems: "center" }}>
        <h2 id="fd-all">All posts</h2>
        <TeamPicker teams={teams} team={team} wide={wide} onTeam={(t) => { setMore(false); onChange({ team: t }); }} />
      </div>
      <div role="group" aria-label="Filter by kind" className="fd-chips">
        <button type="button" className="fd-chip" aria-pressed={!filter} onClick={() => { setMore(false); onChange({ filter: null }); }}>All</button>
        {(Object.keys(FEED_FILTERS) as FeedFilter[]).map((k) => (
          <button key={k} type="button" className="fd-chip" aria-pressed={filter === k} onClick={() => { setMore(false); onChange({ filter: filter === k ? null : k }); }}>{FEED_FILTERS[k]}</button>
        ))}
      </div>
      <div className="fd-panel" style={{ padding: wide ? "6px 18px" : "0 16px" }}>
        {rows.map((p, i) => {
          const { title, sub, who } = rowText(p);
          const k = KIND[p.type];
          return (
            <button key={p.id} type="button" className="fd-lrow" aria-current={selectedId === p.id ? "true" : undefined} onClick={() => open(p.id)} style={{ borderTopColor: i ? undefined : "transparent" }}>
              {authorPicOf(p) ? <Avatar name={who ?? ""} pic={authorPicOf(p)} size={36} className="fd-ini" />
                : <span aria-hidden="true" className="fd-ini" style={{ background: k.bg, color: k.color }}>{p.type === "event" ? "E" : initials(who ?? (p.type === "announcement" ? "Admin" : null))}</span>}
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>{title}<span className="fd-xs" style={{ display: "block", fontWeight: 500 }}>{sub}</span></span>
              {newIds.has(p.id) && !opened.has(p.id) && <span className="fd-dot" role="img" aria-label="new" />}
              {wide && <ChevronRight size={18} aria-hidden="true" className="fd-chev" />}
            </button>
          );
        })}
        {shown.length === 0 && (
          <div style={{ padding: "22px 0", textAlign: "center", fontSize: 14, color: "var(--m3-on-surface-variant)" }}>
            No {what} yet. <button type="button" className="fd-link" style={{ border: 0, background: "none", fontSize: 14, cursor: "pointer" }} onClick={() => onChange({ filter: null, team: null })}>Show all</button>
          </div>
        )}
        {shown.length > limit && <button type="button" className="fd-btn fd-btn-text" style={{ width: "100%", margin: "4px 0" }} onClick={() => setMore(!more)}>{more ? "Show less" : `Show ${shown.length - limit} more`}</button>}
      </div>
    </section>
  );
}
