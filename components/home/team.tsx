"use client";
// Home › From the team (TodayPhone / TodayDesktop): the newest posts as small cards (tag, who and
// when, title, a line, one action). Swipeable on phones, three in a row on desktop.
import Link from "next/link";
import type { ReactNode } from "react";
import { Appreciate, KIND, RsvpButton, startsLine, when } from "@/components/feed/post-card";
import type { FeedPost } from "@/lib/feed";
import { boardHref } from "@/lib/journey";

function parts(p: FeedPost): { who: string; title: string; body: string; action: ReactNode } {
  switch (p.type) {
    case "announcement": return { who: `${p.authorName ?? "Admin"} · ${when(p.at)}`, title: p.title, body: p.body, action: <Link href={boardHref(p.id)} className="hm-link">Read ›</Link> };
    case "event": return { who: startsLine(p.startsAt), title: p.title, body: p.location, action: <RsvpButton post={p} /> };
    case "poll": return { who: `${p.authorName ?? "Someone"} · ${when(p.at)}`, title: p.question, body: "", action: <Link href="/feed" className="hm-link">Vote on Feed ›</Link> };
    case "kudos": return { who: `${p.fromName ?? "Someone"} · ${when(p.at)}`, title: `Kudos to ${p.toName ?? "someone"}`, body: p.body, action: <Appreciate post={p} /> };
    case "quote": return { who: `${p.authorName ?? "Anonymous"} · ${when(p.at)}`, title: p.title || `“${p.body}”`, body: p.title ? p.body : p.attribution ? `— ${p.attribution}` : "", action: <Appreciate post={p} /> };
    case "feedback": return { who: `${p.authorName ?? "Anonymous"} · ${when(p.at)}`, title: p.title, body: p.body, action: <Appreciate post={p} /> };
  }
}

export function FromTheTeam({ posts, newIds }: { posts: FeedPost[]; newIds: string[] }) {
  const fresh = posts.filter((p) => newIds.includes(p.id));
  const show = (fresh.length ? fresh : posts).slice(0, 3);
  if (!show.length) return null;
  return (
    <section aria-labelledby="hm-team" className="hm-sec">
      <div className="hm-sech">
        <h2 id="hm-team">From the team{fresh.length > 0 && <span className="hm-new">{fresh.length} new</span>}</h2>
        <Link href="/feed" className="hm-link">Open Feed ›</Link>
      </div>
      <div className="hm-team">
        {show.map((p) => {
          const k = KIND[p.type];
          const x = parts(p);
          return (
            <article key={p.id} className="hm-teamcard" style={{ background: k.card }}>
              <span className="hm-tag" style={{ background: k.bg, color: k.color }}>{k.label}</span>
              <span className="hm-xs" style={{ fontWeight: 600 }}>{x.who}</span>
              <strong className="hm-teamcard-title">{x.title}</strong>
              {x.body && <span className="hm-teamcard-body">{x.body}</span>}
              <span className="hm-teamcard-act">{x.action}</span>
            </article>
          );
        })}
      </div>
    </section>
  );
}
