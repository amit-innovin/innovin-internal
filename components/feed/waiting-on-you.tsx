"use client";
import Link from "next/link";
import type { FeedPost } from "@/lib/feed";
import { PollOptions, RsvpButton, startsLine, when } from "./post-card";

type Open = Extract<FeedPost, { type: "poll" | "event" }>;
const answered = (p: Open) => (p.type === "poll" ? p.options.some((o) => o.mine) || p.closed : p.mine || p.cancelled);

// Polls you haven't voted in and events you haven't answered. The list is fixed when the page
// loads, so a row you answer stays put and shows your answer (with Undo) instead of vanishing.
export function WaitingOnYou({ posts }: { posts: Open[] }) {
  const left = posts.filter((p) => !answered(p)).length;
  return (
    <section aria-labelledby="fd-wait" className="fd-sec">
      <div className="fd-h2">
        <h2 id="fd-wait">Waiting on you <Link href="/feed?filter=event" className="fd-link" style={{ marginLeft: 6 }}>All events ›</Link></h2>
        <span style={{ fontSize: 13, fontWeight: 700, color: left ? "var(--m3-on-surface-variant)" : "#2E7D4F" }}>{left ? `${left} to answer` : "All answered"}</span>
      </div>
      <div className="fd-panel">
        {posts.length === 0 && <p className="fd-xs" style={{ margin: 0, padding: "16px 0", fontSize: 14 }}>Nothing waiting on you.</p>}
        {posts.map((p) => p.type === "poll" ? (
          <div key={p.id} className="fd-wait-row fd-wait-poll">
            <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>
              {p.question}
              <span className="fd-xs" style={{ display: "block", fontWeight: 500 }}>Poll{p.closesAt ? ` · closes ${when(p.closesAt)}` : ""}{p.team ? ` · ${p.team}` : ""}</span>
            </span>
            <PollOptions post={p} compact />
          </div>
        ) : (
          <div key={p.id} className="fd-wait-row">
            <Link href={`/feed/events/${encodeURIComponent(p.id)}`} style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, color: "inherit", textDecoration: "none", overflowWrap: "anywhere" }}>
              {p.title}
              <span className="fd-xs" style={{ display: "block", fontWeight: 500 }}>Event · {startsLine(p.startsAt)}</span>
            </Link>
            <RsvpButton post={p} outlined />
          </div>
        ))}
      </div>
    </section>
  );
}
